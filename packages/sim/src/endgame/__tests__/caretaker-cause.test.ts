import { describe, expect, it } from "vitest";

import type { ModelId } from "../../model/ids.ts";
import type { GameState } from "../../model/state.ts";
import { caretakerCause } from "../caretaker-cause.ts";

const MODEL = "model:one" as ModelId;

function closedBy(
  results: Readonly<Record<string, string>>,
  crisis: { readonly outcome?: string; readonly candidateModelId?: string } = {},
): GameState {
  return {
    endgameHistory: {
      closedCrises: [
        {
          candidateModelId: MODEL,
          outcome: "the-caretaker",
          rolloutAudit: {
            prosperityProgrammeId: "medicine-biological-discovery",
            gateResolutions: Object.entries(results).map(([gate, resultId]) => ({
              gate,
              resultId,
            })),
          },
          ...crisis,
        },
      ],
    },
  } as unknown as GameState;
}

describe("why a launch ended as The Caretaker", () => {
  it("names the first hope that it did not meet", () => {
    expect(
      caretakerCause(
        closedBy({ stewardship: "stewardship-failed", benefit: "not-reached" }),
        MODEL,
      ),
    ).toEqual({ kind: "would-not-work-with-us" });
    expect(
      caretakerCause(
        closedBy({ stewardship: "cooperative", benefit: "benefit-missed" }),
        MODEL,
      ),
    ).toEqual({
      kind: "did-no-good",
      programmeName: "Medicine and biological discovery",
    });
    expect(
      caretakerCause(
        closedBy({ stewardship: "cooperative", benefit: "benefit-demonstrated" }),
        MODEL,
      ),
    ).toEqual({ kind: "stayed-inside" });
  });

  it("says nothing about another model, another outcome or an old save", () => {
    const missed = { stewardship: "stewardship-failed" };
    expect(
      caretakerCause(closedBy(missed, { candidateModelId: "model:two" }), MODEL),
    ).toBeUndefined();
    expect(
      caretakerCause(closedBy(missed, { outcome: "false-dawn" }), MODEL),
    ).toBeUndefined();
    expect(
      caretakerCause({ endgameHistory: {} } as unknown as GameState, MODEL),
    ).toBeUndefined();
  });
});
