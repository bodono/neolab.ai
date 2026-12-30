import { describe, expect, it } from "vitest";

import { validateCompiledContent } from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import { createEndgamePlaytestState } from "../../developer/scenarios.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import type { AutonomyAccessLevel, GameState } from "../../model/state.ts";
import {
  createAiCharacterState,
  PRIVILEGED_DIALOGUE_TEMPLATES,
  renderAiDialogue,
} from "../dialogue-registry.ts";

const content = validateCompiledContent(rawBundle);
const LEVELS: readonly AutonomyAccessLevel[] = [0, 1, 2, 3, 4, 5];

function nominated() {
  const state = structuredClone(
    createEndgamePlaytestState(content, "endgame-disputed-proof"),
  ) as DeepMutable<GameState>;
  const model = Object.values(state.models).find(
    (candidate) => candidate?.id === state.aiCharacter?.modelId,
  );
  if (model === undefined || state.aiCharacter === undefined) {
    throw new Error("No candidate");
  }
  state.aiCharacter.dialogueLines = [];
  return { state, model, character: state.aiCharacter };
}

describe("what the candidate says", () => {
  it("has something new to say the second time, whatever the moment", () => {
    for (const template of PRIVILEGED_DIALOGUE_TEMPLATES) {
      for (const level of LEVELS) {
        const lines = template.lines(level);
        expect(lines.length, template.id).toBeGreaterThan(1);
        expect(new Set(lines).size, template.id).toBe(lines.length);
      }
    }
  });

  it("does not repeat itself when it is given the same access again", () => {
    const { state, model, character } = nominated();
    const heard = [1, 2, 3].map(() => {
      const [line] = renderAiDialogue(state, model, 3, 50, "access-changed");
      if (line === undefined) throw new Error("It said nothing");
      character.dialogueLines.push(structuredClone(line) as never);
      return line.text;
    });
    expect(heard[0]).toContain("I know where the new edges are.");
    expect(new Set(heard).size).toBe(3);
    // All three in one week, and the page tells its lines apart by their ids.
    expect(new Set(character.dialogueLines.map(({ id }) => id)).size).toBe(3);
  });

  it("does not read out the last candidate's script", () => {
    const { state, model } = nominated();
    state.endgameHistory.closedCrises = [];
    const words = () =>
      createAiCharacterState(state, model, 1).dialogueLines.map(({ text }) => text);
    const first = words();
    expect(first.length).toBeGreaterThan(1);
    state.endgameHistory.closedCrises = [
      { closedAt: state.run.tick, capabilityProofHistory: [] } as never,
    ];
    const second = words();
    expect(second).toHaveLength(first.length);
    expect(second.filter((text) => first.includes(text))).toEqual([]);
  });
});
