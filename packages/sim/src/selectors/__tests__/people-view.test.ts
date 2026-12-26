import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type CompiledContent,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import { createNewGame } from "../../engine/create-new-game.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import type { GameState } from "../../model/state.ts";
import { cashMillions, tick } from "../../model/units.ts";
import { seed128 } from "../../random/seed.ts";
import { projectPeopleAbilityView, projectPeopleView } from "../people-view.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);

function newState(): GameState {
  return createNewGame(
    {
      seed: seed128("0123456789abcdef0123456789abcdef"),
      difficultyId: contentId("base:difficulty.standard"),
      leaderId: contentId("base:leader.sam-altmann"),
      mandateId: contentId("base:mandate.build-the-science"),
    },
    content,
  );
}

describe("projectPeopleView", () => {
  it("keeps researcher effect scopes distinct and explains stacking", () => {
    for (const definition of Object.values(content.researchers.definitions)) {
      for (const ability of [definition.signature, definition.passive]) {
        const projected = projectPeopleAbilityView(ability);
        const labels = projected.effects.map((effect) => effect.displayLabel);
        expect(new Set(labels).size, definition.displayName).toBe(labels.length);
        for (const effect of projected.effects) {
          expect(effect.explanation).not.toHaveLength(0);
        }
        for (const mode of projected.modes) {
          const modeLabels = mode.effects.map((effect) => effect.displayLabel);
          expect(
            new Set(modeLabels).size,
            `${definition.displayName} · ${mode.label}`,
          ).toBe(modeLabels.length);
        }
      }
    }

    const geoff = content.researchers.definitions["base:researcher.geoff-deen"]?.passive;
    const ian =
      content.researchers.definitions["base:researcher.ian-goodfriend"]?.signature;
    const ianPassive =
      content.researchers.definitions["base:researcher.ian-goodfriend"]?.passive;
    if (geoff === undefined || ian === undefined || ianPassive === undefined)
      throw new Error("catalogue fixture missing");
    expect(
      projectPeopleAbilityView(geoff).effects.map((effect) => effect.displayLabel),
    ).toEqual(["Owned-GPU power cost −10%"]);
    expect(
      projectPeopleAbilityView(ian).effects.map((effect) => effect.displayLabel),
    ).toEqual([
      "Multimodality domain research output +5%",
      "Security Containment safety programme research output +5%",
    ]);
    expect(
      projectPeopleAbilityView(ianPassive).effects.map((effect) => effect.displayLabel),
    ).toEqual(["Incident risk −10%"]);
  });

  it("projects fixed listed terms without hidden acceptance probabilities", () => {
    const state = newState();
    const view = projectPeopleView(state, content, state.run.playerLabId);
    expect(view.slots).toMatchObject({ occupied: 0, unlocked: 3, vacant: 3 });
    expect(view.market.candidates).toHaveLength(6);
    expect(view.assignmentOptions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "capability-program",
          role: "lead",
          // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- vitest types stringMatching as any
          label: expect.stringMatching(/^Lead · /),
        }),
      ]),
    );
    // Leading a research area is the only assignment: no advisor seats, no
    // institutional councils, and no postings that appear and vanish with
    // whichever project happens to be in flight.
    expect(
      view.assignmentOptions.every(
        (option) =>
          option.role === "lead" &&
          (option.kind === "capability-program" || option.kind === "safety-program"),
      ),
    ).toBe(true);
    const listedTerms = view.market.candidates[0]?.listedTerms;
    expect(listedTerms).toBeDefined();
    if (listedTerms === undefined) throw new Error("Listed terms missing");
    expect(typeof listedTerms.salaryMillionsPerCycle).toBe("number");
    expect(typeof listedTerms.signingCashMillions).toBe("number");
    expect(typeof listedTerms.auraCost).toBe("number");
    expect(listedTerms.blockers).toEqual([]);
    for (const candidate of view.market.candidates) {
      const definition = content.researchers.definitions[candidate.definitionId];
      expect(definition).toBeDefined();
      expect(candidate.researchSkills).toHaveLength(10);
      for (const skill of candidate.researchSkills) {
        expect(skill.level).toBe(definition?.skills[skill.skillKey] ?? 0);
        expect(skill.leadOutputBonusPercent).toBe(skill.level * 3);
      }
    }
    expect(JSON.stringify(view)).not.toMatch(
      /acceptanceProbability|candidateThreshold|cashVarianceDraw|\"draw\"/,
    );
  });

  it("projects the real-world inspiration and optional sourced summary", () => {
    const state = newState();
    const initial = projectPeopleView(state, content, state.run.playerLabId);
    const candidate = initial.market.candidates[0];
    if (candidate === undefined) throw new Error("talent-market fixture missing");

    const definition = content.researchers.definitions[candidate.definitionId];
    if (definition === undefined) throw new Error("researcher definition missing");
    const stagedDefinition = {
      ...definition,
      inspirationSummary:
        "A sourced account of the real researcher’s professional contribution.",
    };
    const stagedContent: CompiledContent = {
      ...content,
      researchers: {
        ...content.researchers,
        definitions: {
          ...content.researchers.definitions,
          [candidate.definitionId]: stagedDefinition,
        },
      },
    };

    const projected = projectPeopleView(
      state,
      stagedContent,
      state.run.playerLabId,
    ).market.candidates.find((person) => person.definitionId === candidate.definitionId);

    expect(projected).toMatchObject({
      inspirationName: stagedDefinition.inspirationName,
      inspirationSummary: stagedDefinition.inspirationSummary,
    });
  });

  it("projects roster assignments, conditions, warnings, and dismissal costs", () => {
    const state = structuredClone(newState()) as DeepMutable<GameState>;
    const lab = state.labs[state.run.playerLabId];
    const researcher = Object.values(state.researchers).find(
      (candidate) => candidate.definitionId === "base:researcher.andrew-n-gee",
    );
    const researcherId = researcher?.id;
    const definition =
      researcher === undefined
        ? undefined
        : content.researchers.definitions[researcher.definitionId];
    if (
      lab === undefined ||
      researcherId === undefined ||
      researcher === undefined ||
      definition === undefined
    ) {
      throw new Error("people view fixture missing");
    }
    researcher.employerLabId = state.run.playerLabId;
    researcher.employedAt = state.run.tick;
    researcher.status = "employed";
    researcher.housing = "unhoused";
    researcher.unhousedSince = state.run.tick;
    researcher.assignment = {
      kind: "capability-program",
      targetId: contentId("base:domain.architectures"),
      role: "lead",
      assignedAt: state.run.tick,
    };
    researcher.contract = {
      salaryPerCycle: cashMillions(1),
      signingCash: cashMillions(6),
      auraCost: 8,
      agreedAt: state.run.tick,
    };
    const rivalLab = Object.values(state.labs).find((candidate) => {
      return candidate.control === "rival";
    });
    if (rivalLab === undefined) throw new Error("rival lab fixture missing");
    researcher.poaching = {
      id: "run:people:test-poaching",
      rivalLabId: rivalLab.id,
      stage: "counteroffer",
      signalledAt: state.run.tick,
      counterofferAt: state.run.tick,
      resolvesAt: tick(state.run.tick + 3),
      rivalOfferStrength: 60,
      playerRetentionStrength: 0,
    };
    lab.roster.researcherIds.push(researcherId);

    const person = projectPeopleView(state, content, state.run.playerLabId).roster[0];
    expect(person).toMatchObject({
      researcherId,
      housing: "unhoused",
      assignment: { role: "lead" },
      contract: { salaryMillionsPerCycle: 1 },
      rivalApproach: {
        stage: "counteroffer",
        rivalLabName: content.labs[rivalLab.definitionId]?.displayName,
        resolvesInWeeks: 3,
        retentionResponseKind: "none",
        retentionResponseLabel: "No retention offer submitted",
        offers: [
          { package: "reassurance", cashMillions: 0.5, aura: 0, colleagueMorale: 0 },
          { package: "serious", cashMillions: 1.5, aura: 1, colleagueMorale: 0 },
          { package: "match", cashMillions: 8, aura: 6, colleagueMorale: 5 },
        ],
      },
      dismissal: { severanceCashMillions: 2, auraLoss: 3 },
    });
    if (person === undefined) throw new Error("person missing");
    // The departure ledger: unhoused and an active rival approach both feed the
    // pressure, and the top factors name what is driving it.
    expect(person.departure.topFactors).toEqual(
      expect.arrayContaining(["unhoused", "rival contact"]),
    );
    // transferFraction mirrored: 0.6 - security/250 - loyalty/500, clamped.
    const security = lab.safety.securityPosture;
    expect(person.knowledgeTransferPercent).toBe(
      Math.round(
        Math.min(0.6, Math.max(0.2, 0.6 - security / 250 - researcher.loyalty / 500)) *
          100,
      ),
    );
    expect(person?.assignment?.label).toContain("Lead");
    expect(person?.warnings).toEqual(
      expect.arrayContaining([
        "Unhoused · reduced effectiveness",
        "Rival contact reported",
      ]),
    );

    researcher.poaching.playerRetentionStrength = 13;
    expect(
      projectPeopleView(state, content, state.run.playerLabId).roster[0]?.rivalApproach,
    ).toMatchObject({
      retentionResponseKind: "serious",
      retentionResponseLabel: "Serious retention package recorded",
    });
  });
});
