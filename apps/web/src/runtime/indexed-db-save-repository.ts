import {
  createSaveEnvelope,
  inspectSaveEnvelope,
  loadSaveEnvelope,
  MAX_SAVE_IMPORT_BYTES,
  parseImportedSaveBlob,
  resolveImportedEnvelope,
  saveMetadataFromEnvelope,
  SaveLoadError,
  type ImportSaveResult,
  type LoadSaveResult,
  type SaveEnvelopeV1,
  type SaveInventory,
  type SaveMetadata,
  type SaveRepository,
  type UnreadableSave,
  type WriteSaveRequest,
} from "@neolab/sim/public";

const DATABASE_VERSION = 1;
const RECORD_STORE = "save-records";
const SLOT_STORE = "save-slots";

interface SaveSlotPointer {
  readonly saveId: string;
  readonly recordId: string;
}

export interface IndexedDbSaveRepositoryOptions {
  readonly indexedDb?: IDBFactory;
  readonly databaseName?: string;
  readonly maxImportBytes?: number;
  /** Deterministic failure seam used to prove pointer-swap atomicity. */
  readonly beforePointerSwap?: (envelope: SaveEnvelopeV1) => void;
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.addEventListener("success", () => resolve(request.result), { once: true });
    request.addEventListener(
      "error",
      () => reject(request.error ?? new Error("IndexedDB request failed")),
      { once: true },
    );
  });
}

function transactionCompletion(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.addEventListener("complete", () => resolve(), { once: true });
    transaction.addEventListener(
      "abort",
      () => reject(transaction.error ?? new Error("IndexedDB transaction aborted")),
      { once: true },
    );
    transaction.addEventListener(
      "error",
      () => reject(transaction.error ?? new Error("IndexedDB transaction failed")),
      { once: true },
    );
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parsePointer(value: unknown): SaveSlotPointer {
  if (
    !isRecord(value) ||
    typeof value["saveId"] !== "string" ||
    typeof value["recordId"] !== "string"
  ) {
    throw new SaveLoadError("corrupt IndexedDB slot pointer");
  }
  return { saveId: value["saveId"], recordId: value["recordId"] };
}

/** The envelope inside a stored record, not yet checked in any way. */
function storedEnvelope(value: unknown): unknown {
  if (!isRecord(value) || value["envelope"] === undefined) {
    throw new SaveLoadError("corrupt IndexedDB save record");
  }
  return value["envelope"];
}

/** A text field of an envelope that may itself be damaged. */
function envelopeText(
  envelope: unknown,
  field: "displayName" | "createdAtIso" | "updatedAtIso" | "checksum",
): string | undefined {
  const value = isRecord(envelope) ? envelope[field] : undefined;
  return typeof value === "string" && value !== "" ? value : undefined;
}

function describeUnreadable(
  saveId: string,
  envelope: unknown,
  error: unknown,
): UnreadableSave {
  const displayName = envelopeText(envelope, "displayName");
  const updatedAtIso = envelopeText(envelope, "updatedAtIso");
  return {
    saveId,
    ...(displayName === undefined ? {} : { displayName }),
    ...(updatedAtIso === undefined ? {} : { updatedAtIso }),
    reason: error instanceof SaveLoadError ? error.detail : String(error),
    exportable: envelope !== undefined,
  };
}

function persistenceError(error: unknown): SaveLoadError {
  return error instanceof SaveLoadError
    ? error
    : new SaveLoadError(
        `browser storage failed: ${error instanceof Error ? error.message : String(error)}`,
      );
}

/** Browser production adapter. Canonical state remains behind SaveRepository. */
export class IndexedDbSaveRepository implements SaveRepository {
  readonly #factory: IDBFactory;
  readonly #databaseName: string;
  readonly #maxImportBytes: number;
  readonly #beforePointerSwap: ((envelope: SaveEnvelopeV1) => void) | undefined;
  #databasePromise: Promise<IDBDatabase> | undefined;

  constructor(options: IndexedDbSaveRepositoryOptions = {}) {
    const factory = options.indexedDb ?? globalThis.indexedDB;
    if (factory === undefined) {
      throw new SaveLoadError("IndexedDB is not available in this browser");
    }
    this.#factory = factory;
    this.#databaseName = options.databaseName ?? "neolab.ai-saves";
    this.#maxImportBytes = options.maxImportBytes ?? MAX_SAVE_IMPORT_BYTES;
    this.#beforePointerSwap = options.beforePointerSwap;
  }

  async list(): Promise<SaveMetadata[]> {
    return [...(await this.inventory()).saves];
  }

  async inventory(): Promise<SaveInventory> {
    try {
      const database = await this.#database();
      const transaction = database.transaction([SLOT_STORE, RECORD_STORE], "readonly");
      const completion = transactionCompletion(transaction);
      const [pointerValues, recordValues] = await Promise.all([
        requestResult(transaction.objectStore(SLOT_STORE).getAll()),
        requestResult(transaction.objectStore(RECORD_STORE).getAll()),
      ]);
      await completion;
      const records = new Map(
        recordValues
          .filter(isRecord)
          .map((record) => [record["recordId"], record] as const),
      );
      const saves: SaveMetadata[] = [];
      const unreadable: UnreadableSave[] = [];
      for (const value of pointerValues) {
        // The store is keyed by saveId, so even a damaged slot has one.
        const saveId = String((value as { readonly saveId: unknown }).saveId);
        let envelope: unknown;
        try {
          const record = records.get(parsePointer(value).recordId);
          if (record === undefined) {
            throw new SaveLoadError(`save slot "${saveId}" has no record`);
          }
          envelope = storedEnvelope(record);
          // The slot is what load, export and delete go by.
          saves.push({
            ...saveMetadataFromEnvelope(inspectSaveEnvelope(envelope)),
            saveId,
          });
        } catch (error) {
          unreadable.push(describeUnreadable(saveId, envelope, error));
        }
      }
      saves.sort((left, right) =>
        left.updatedAtIso === right.updatedAtIso
          ? left.saveId < right.saveId
            ? -1
            : 1
          : left.updatedAtIso > right.updatedAtIso
            ? -1
            : 1,
      );
      return { saves, unreadable };
    } catch (error) {
      throw persistenceError(error);
    }
  }

  async load(saveId: string): Promise<LoadSaveResult> {
    try {
      const envelope = await this.#readEnvelope(saveId);
      if (envelope === undefined) throw new SaveLoadError(`no save "${saveId}"`);
      const loaded = loadSaveEnvelope(envelope);
      return {
        state: loaded.state,
        metadata: saveMetadataFromEnvelope(loaded.envelope),
      };
    } catch (error) {
      throw persistenceError(error);
    }
  }

  async write(request: WriteSaveRequest): Promise<SaveMetadata> {
    try {
      let createdAtIso: string | undefined;
      try {
        createdAtIso = envelopeText(
          await this.#readEnvelope(request.saveId),
          "createdAtIso",
        );
      } catch (error) {
        // A deliberately written replacement must be able to repair a poisoned
        // slot. The new envelope is still validated before its pointer is
        // committed; only the unusable predecessor's creation date is lost.
        if (!(error instanceof SaveLoadError)) throw error;
      }
      const envelope = createSaveEnvelope(request.state, {
        saveId: request.saveId,
        slotType: request.slotType,
        displayName: request.displayName,
        contentHash: request.contentHash,
        nowIso: request.nowIso,
        ...(createdAtIso === undefined ? {} : { createdAtIso }),
      });
      await this.#commitEnvelope(envelope);
      return saveMetadataFromEnvelope(envelope);
    } catch (error) {
      throw persistenceError(error);
    }
  }

  async delete(saveId: string): Promise<void> {
    try {
      const database = await this.#database();
      const transaction = database.transaction([SLOT_STORE, RECORD_STORE], "readwrite");
      const completion = transactionCompletion(transaction);
      const slots = transaction.objectStore(SLOT_STORE);
      const records = transaction.objectStore(RECORD_STORE);
      const pointerValue: unknown = await requestResult(slots.get(saveId));
      if (pointerValue !== undefined) {
        // A damaged slot must still be removable, even if it names no record.
        const recordId = isRecord(pointerValue) ? pointerValue["recordId"] : undefined;
        if (typeof recordId === "string") await requestResult(records.delete(recordId));
        await requestResult(slots.delete(saveId));
      }
      await completion;
    } catch (error) {
      throw persistenceError(error);
    }
  }

  /** Exports exactly what is stored, so a save this build cannot open can be kept. */
  async export(saveId: string): Promise<Blob> {
    try {
      const envelope = await this.#readEnvelope(saveId);
      if (envelope === undefined) throw new SaveLoadError(`no save "${saveId}"`);
      return new Blob([JSON.stringify(envelope)], {
        type: "application/json",
      });
    } catch (error) {
      throw persistenceError(error);
    }
  }

  async import(file: Blob): Promise<ImportSaveResult> {
    try {
      const { envelope, separateRun } = await resolveImportedEnvelope(
        await parseImportedSaveBlob(file, this.#maxImportBytes),
        (saveId) => this.#storedChecksum(saveId),
      );
      await this.#commitEnvelope(envelope);
      return { metadata: saveMetadataFromEnvelope(envelope), separateRun };
    } catch (error) {
      throw persistenceError(error);
    }
  }

  close(): void {
    void this.#databasePromise?.then((database) => database.close());
    this.#databasePromise = undefined;
  }

  async #database(): Promise<IDBDatabase> {
    this.#databasePromise ??= new Promise((resolve, reject) => {
      const request = this.#factory.open(this.#databaseName, DATABASE_VERSION);
      request.addEventListener("upgradeneeded", () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(RECORD_STORE)) {
          database.createObjectStore(RECORD_STORE, { keyPath: "recordId" });
        }
        if (!database.objectStoreNames.contains(SLOT_STORE)) {
          database.createObjectStore(SLOT_STORE, { keyPath: "saveId" });
        }
      });
      request.addEventListener("success", () => resolve(request.result), {
        once: true,
      });
      request.addEventListener(
        "error",
        () => reject(request.error ?? new Error("Could not open IndexedDB")),
        { once: true },
      );
      request.addEventListener(
        "blocked",
        () => reject(new Error("IndexedDB upgrade is blocked by another tab")),
        { once: true },
      );
    });
    return this.#databasePromise;
  }

  /** Checksum recorded in a slot; a damaged slot counts as occupied. */
  async #storedChecksum(saveId: string): Promise<string | undefined> {
    try {
      const envelope = await this.#readEnvelope(saveId);
      return envelope === undefined
        ? undefined
        : (envelopeText(envelope, "checksum") ?? "unreadable");
    } catch (error) {
      if (error instanceof SaveLoadError) return "unreadable";
      throw error;
    }
  }

  /** The unchecked envelope in a slot, or undefined when the slot is free. */
  async #readEnvelope(saveId: string): Promise<unknown> {
    const database = await this.#database();
    const transaction = database.transaction([SLOT_STORE, RECORD_STORE], "readonly");
    const completion = transactionCompletion(transaction);
    const pointerValue: unknown = await requestResult(
      transaction.objectStore(SLOT_STORE).get(saveId),
    );
    if (pointerValue === undefined) {
      await completion;
      return undefined;
    }
    const pointer = parsePointer(pointerValue);
    const recordValue: unknown = await requestResult(
      transaction.objectStore(RECORD_STORE).get(pointer.recordId),
    );
    await completion;
    if (recordValue === undefined) {
      throw new SaveLoadError(`save slot "${saveId}" has no record`);
    }
    return storedEnvelope(recordValue);
  }

  async #commitEnvelope(envelope: SaveEnvelopeV1): Promise<void> {
    const database = await this.#database();
    const transaction = database.transaction([SLOT_STORE, RECORD_STORE], "readwrite");
    const completion = transactionCompletion(transaction);
    try {
      const slots = transaction.objectStore(SLOT_STORE);
      const records = transaction.objectStore(RECORD_STORE);
      const previousValue: unknown = await requestResult(slots.get(envelope.saveId));
      const previousRecordId = isRecord(previousValue)
        ? previousValue["recordId"]
        : undefined;
      const recordId = `${envelope.saveId}:${envelope.updatedAtIso}:${envelope.checksum}`;
      await requestResult(records.put({ recordId, envelope }));
      const stagedValue: unknown = await requestResult(records.get(recordId));
      loadSaveEnvelope(storedEnvelope(stagedValue));
      this.#beforePointerSwap?.(envelope);
      await requestResult(slots.put({ saveId: envelope.saveId, recordId }));
      if (typeof previousRecordId === "string" && previousRecordId !== recordId) {
        await requestResult(records.delete(previousRecordId));
      }
      await completion;
    } catch (error) {
      try {
        transaction.abort();
      } catch {
        // A transaction which already failed is already rolling back.
      }
      await completion.catch(() => undefined);
      throw error;
    }
  }
}
