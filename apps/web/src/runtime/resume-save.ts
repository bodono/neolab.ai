import {
  runAutosaveId,
  stateHash,
  type LoadSaveResult,
  type SaveRepository,
} from "@neolab/sim/public";

import { replayRunId } from "./run-identity.ts";

type SavedState = LoadSaveResult["state"];

/**
 * Open a save to play on from it.
 *
 * Playing writes to the run's autosave slot, so going back to an earlier save,
 * such as a Crisis Start checkpoint, would lose everything played since. When
 * that slot holds something the save does not lead to, the replay becomes a run
 * of its own, with its own autosave, later checkpoints and high score.
 */
export async function resumeSave(
  repository: SaveRepository,
  saveId: string,
): Promise<SavedState> {
  const { state } = await repository.load(saveId);
  const autosaveId = runAutosaveId(state.run.runId);
  if (saveId === autosaveId) return state;
  if (!(await autosaveWouldBeLost(repository, autosaveId, state))) return state;
  const runId = replayRunId(state.run.runId) as SavedState["run"]["runId"];
  return { ...state, run: { ...state.run, runId } };
}

async function autosaveWouldBeLost(
  repository: SaveRepository,
  autosaveId: string,
  resumed: SavedState,
): Promise<boolean> {
  let autosaved: SavedState;
  try {
    autosaved = (await repository.load(autosaveId)).state;
  } catch {
    // Either the slot is free, or it holds a save this version cannot open but
    // the player can still export.
    const { saves, unreadable } = await repository.inventory();
    return [...saves, ...unreadable].some((save) => save.saveId === autosaveId);
  }
  if (autosaved.run.tick !== resumed.run.tick) {
    return autosaved.run.tick > resumed.run.tick;
  }
  return stateHash(autosaved) !== stateHash(resumed);
}
