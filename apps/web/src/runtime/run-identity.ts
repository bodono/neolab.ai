const REPLAY_MARKER = ":replay:";

function uniqueSuffix(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export function uniqueRunId(seed: string): string {
  return `run:${seed.slice(0, 12)}:${uniqueSuffix()}`;
}

/** Identity for playing on from an earlier point of a run that has moved on. */
export function replayRunId(runId: string): string {
  return `${runId.split(REPLAY_MARKER)[0] ?? runId}${REPLAY_MARKER}${uniqueSuffix()}`;
}

/** True for a replay's run id, and for any save id built from it. */
export function isReplayId(id: string): boolean {
  return id.includes(REPLAY_MARKER);
}
