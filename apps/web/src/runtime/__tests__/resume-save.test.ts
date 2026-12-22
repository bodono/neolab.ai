import { loadCompiledContent } from "@neolab/content";
import {
  createNewGame,
  MemoryHighScoreRepository,
  MemorySaveRepository,
  runAutosaveId,
  seed128,
  stateHash,
  type LoadSaveResult,
  type NewGameConfig,
  type SaveInventory,
} from "@neolab/sim/public";
import { describe, expect, it } from "vitest";

import type { AnimationFrameScheduler } from "../animation-frame-clock-driver.ts";
import { BrowserGameRuntime, RETAINED_RUN_AUTOSAVES } from "../browser-game-runtime.ts";
import { resumeSave } from "../resume-save.ts";

type SavedState = LoadSaveResult["state"];

const content = loadCompiledContent();
const CHECKPOINT = "crisis-start-test";

const scheduler: AnimationFrameScheduler = {
  now: () => 0,
  requestFrame: () => 1,
  cancelFrame: () => undefined,
};

/** Each write happens a second after the last, so recency is well defined. */
let elapsedSeconds = 0;
const nowIso = (): string =>
  new Date(Date.UTC(2026, 0, 1, 0, 0, (elapsedSeconds += 1))).toISOString();

function newRun(runId = "run:original"): SavedState {
  return createNewGame(
    {
      seed: seed128("0123456789abcdef0123456789abcdef"),
      difficultyId: Object.keys(content.difficulties)[0] as NewGameConfig["difficultyId"],
      leaderId: Object.keys(content.leaders)[0] as NewGameConfig["leaderId"],
      mandateId: Object.keys(content.mandates)[0] as NewGameConfig["mandateId"],
      runId,
    },
    content,
  );
}

/** Play some weeks, save and leave. Returns what the run's autosave now holds. */
async function play(
  repository: MemorySaveRepository,
  state: SavedState,
  weeks: number,
): Promise<SavedState> {
  const runtime = new BrowserGameRuntime(state, content, {
    scheduler,
    saveRepository: repository,
    highScoreRepository: new MemoryHighScoreRepository(),
    nowIso,
  });
  for (let week = 0; week < weeks; week += 1) runtime.stepOneTick();
  await runtime.saveForExit();
  runtime.dispose();
  return (await repository.load(runAutosaveId(state.run.runId))).state;
}

function store(
  repository: MemorySaveRepository,
  state: SavedState,
  slot: "autosave" | "crisis-checkpoint",
): Promise<unknown> {
  const autosave = slot === "autosave";
  return repository.write({
    state,
    saveId: autosave ? runAutosaveId(state.run.runId) : CHECKPOINT,
    slotType: slot,
    displayName: autosave ? "OpenBrain Autosave" : "OpenBrain Crisis Start",
    contentHash: content.manifest.bundleHash,
    nowIso: nowIso(),
  });
}

/** A run with a checkpoint at the week it began and an autosave some weeks later. */
async function runPlayedPastCheckpoint(repository: MemorySaveRepository) {
  const start = newRun();
  await store(repository, start, "crisis-checkpoint");
  return play(repository, start, 3);
}

describe("resuming a save", () => {
  it("keeps the later autosave when a checkpoint is replayed", async () => {
    const repository = new MemorySaveRepository();
    const later = await runPlayedPastCheckpoint(repository);

    const replay = await resumeSave(repository, CHECKPOINT);
    expect(replay.run.tick).toBe(0);
    const replayed = await play(repository, replay, 1);

    const original = await repository.load(runAutosaveId(later.run.runId));
    expect(stateHash(original.state)).toBe(stateHash(later));
    expect(replayed.run.tick).toBe(1);
    expect((await repository.list()).map((save) => save.displayName).sort()).toEqual([
      expect.stringMatching(/ Autosave · \d{4} week \d+$/),
      expect.stringMatching(/ Replay · \d{4} week \d+$/),
      "OpenBrain Crisis Start",
    ]);
  });

  it("gives every replay its own slot, and resumes each one in place", async () => {
    const repository = new MemorySaveRepository();
    await runPlayedPastCheckpoint(repository);
    const first = await play(repository, await resumeSave(repository, CHECKPOINT), 1);
    const second = await play(repository, await resumeSave(repository, CHECKPOINT), 2);
    expect(second.run.runId).not.toBe(first.run.runId);

    const slot = runAutosaveId(first.run.runId);
    const resumed = await resumeSave(repository, slot);
    expect(resumed.run.runId).toBe(first.run.runId);
    await play(repository, resumed, 4);
    expect((await repository.load(slot)).state.run.tick).toBe(5);
    expect(await repository.list()).toHaveLength(4);
  });

  it("changes only the run's identity, so a replay plays out as the run did", async () => {
    const repository = new MemorySaveRepository();
    const later = await runPlayedPastCheckpoint(repository);
    const replayed = await play(repository, await resumeSave(repository, CHECKPOINT), 3);
    expect({ ...replayed, run: { ...replayed.run, runId: later.run.runId } }).toEqual(
      later,
    );
  });

  it.each([
    ["the run has no autosave", undefined],
    ["the autosave is from before the checkpoint", 1],
    ["the autosave is the same as the checkpoint", 2],
  ])("continues the same run when %s", async (_case, autosaveWeek) => {
    const repository = new MemorySaveRepository();
    const weeks = [newRun()];
    for (let week = 1; week <= 2; week += 1) {
      weeks.push(await play(new MemorySaveRepository(), weeks[week - 1]!, 1));
    }
    if (autosaveWeek !== undefined) {
      await store(repository, weeks[autosaveWeek]!, "autosave");
    }
    await store(repository, weeks[2]!, "crisis-checkpoint");
    expect((await resumeSave(repository, CHECKPOINT)).run).toMatchObject({
      runId: "run:original",
      tick: 2,
    });
  });

  it("keeps an autosave this version cannot open", async () => {
    class DamagedAutosave extends MemorySaveRepository {
      override load(saveId: string): Promise<LoadSaveResult> {
        return saveId === runAutosaveId("run:original")
          ? Promise.reject(new Error("checksum mismatch"))
          : super.load(saveId);
      }
      override inventory(): Promise<SaveInventory> {
        const saveId = runAutosaveId("run:original");
        return Promise.resolve({
          saves: [],
          unreadable: [{ saveId, reason: "checksum mismatch", exportable: true }],
        });
      }
    }
    const repository = new DamagedAutosave();
    await store(repository, newRun(), "crisis-checkpoint");
    expect((await resumeSave(repository, CHECKPOINT)).run.runId).not.toBe("run:original");
  });

  it("does not lose progress when an imported save is continued twice", async () => {
    const source = new MemorySaveRepository();
    await store(source, newRun(), "crisis-checkpoint");
    const repository = new MemorySaveRepository();
    const { metadata } = await repository.import(await source.export(CHECKPOINT));

    const first = await play(
      repository,
      await resumeSave(repository, metadata.saveId),
      3,
    );
    await play(repository, await resumeSave(repository, metadata.saveId), 1);
    const kept = await repository.load(runAutosaveId(first.run.runId));
    expect(stateHash(kept.state)).toBe(stateHash(first));
  });

  it("never clears out the original run to make room for replays", async () => {
    const repository = new MemorySaveRepository();
    const later = await runPlayedPastCheckpoint(repository);
    for (let replay = 0; replay < RETAINED_RUN_AUTOSAVES + 2; replay += 1) {
      await play(repository, await resumeSave(repository, CHECKPOINT), 1);
    }
    const names = (await repository.list()).map((save) => save.displayName);
    expect(names.filter((name) => name.includes(" Replay · "))).toHaveLength(
      RETAINED_RUN_AUTOSAVES,
    );
    const original = await repository.load(runAutosaveId(later.run.runId));
    expect(stateHash(original.state)).toBe(stateHash(later));
  });
});
