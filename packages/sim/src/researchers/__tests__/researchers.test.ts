import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type CompiledContent,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import { createNewGame } from "../../engine/create-new-game.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { resolveResearcherStack } from "../../engine/modifier-resolver.ts";
import { createTransaction } from "../../engine/transaction.ts";
import type { ModifierId, ResearcherId } from "../../model/ids.ts";
import {
  calendarFromTick,
  type GameState,
  type ResearcherAssignmentState,
} from "../../model/state.ts";
import { tick } from "../../model/units.ts";
import { seed128 } from "../../random/seed.ts";
import { calculateDomainOutput } from "../../research/research.ts";
import { assignResearcher, quoteResearcherAssignment } from "../assignments.ts";
import {
  programmeModifierTarget,
  quoteResearcherContribution,
  syncResearcherAbilityModifiers,
} from "../researchers.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);
const architectures = contentId("base:domain.architectures");
const hintoff = contentId("base:researcher.geoffrey-hintoff") as unknown as ResearcherId;
const benji = contentId("base:researcher.joshua-benji") as unknown as ResearcherId;
const lemon = contentId("base:researcher.ian-lemon") as unknown as ResearcherId;
const reinforcementAgency = contentId("base:domain.reinforcement-agency");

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

function mutable(state: GameState): DeepMutable<GameState> {
  return structuredClone(state) as DeepMutable<GameState>;
}

function requireDraftResearcher(
  state: DeepMutable<GameState>,
  researcherId: ResearcherId,
) {
  const researcher = state.researchers[researcherId];
  if (researcher === undefined) throw new Error(`missing ${researcherId}`);
  return researcher;
}

function setTick(state: DeepMutable<GameState>, value: number): void {
  state.run.tick = tick(value);
  state.run.calendar = calendarFromTick(value);
}

function employ(
  state: DeepMutable<GameState>,
  researcherId: ResearcherId,
  assignment?: ResearcherAssignmentState,
): void {
  const researcher = state.researchers[researcherId];
  const lab = state.labs[state.run.playerLabId];
  if (researcher === undefined || lab === undefined) throw new Error("fixture missing");
  researcher.employerLabId = state.run.playerLabId;
  researcher.employedAt = state.run.tick;
  researcher.status = "employed";
  researcher.housing = "housed";
  if (assignment !== undefined) researcher.assignment = structuredClone(assignment);
  lab.roster.researcherIds.push(researcherId);
  state.talentMarket.visibleResearcherIds =
    state.talentMarket.visibleResearcherIds.filter((id) => id !== researcherId);
}

function sync(state: GameState, researcherId: ResearcherId): GameState {
  const tx = createTransaction(state);
  syncResearcherAbilityModifiers(tx, content, researcherId);
  return tx.commit({ description: "sync researcher test" }).state;
}

describe("compiled researcher catalogue", () => {
  it("ships the released catalogue with complete review and presentation records", () => {
    // 119: the released catalogue, including the ten 2026 roster additions.
    expect(content.researchers.orderedIds).toHaveLength(119);
    for (const researcher of Object.values(content.researchers.definitions)) {
      expect(researcher.eventReactions).toHaveLength(3);
      expect(researcher.feedLines.length).toBeGreaterThanOrEqual(6);
      expect(researcher.sources.length).toBeGreaterThan(0);
      expect(researcher.biography.length).toBeGreaterThan(100);
      expect(researcher.portrait.brief.length).toBeGreaterThan(20);
      expect(researcher.portrait.altText.length).toBeGreaterThan(20);
      expect(researcher.review.reviewedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
    for (const researcher of Object.values(content.researchers.definitions)) {
      expect(
        researcher.signature.eligibleAssignments.every(
          (kind) => kind === "capability-program" || kind === "safety-program",
        ),
        researcher.displayName,
      ).toBe(true);
    }
    expect(Object.keys(newState().researchers)).toEqual(content.researchers.orderedIds);
  });
});

describe("researcher contributions and abilities", () => {
  it("quotes the baseline lead bonus and the four-week signature ramp", () => {
    const base = mutable(newState());
    employ(base, hintoff, {
      kind: "capability-program",
      targetId: architectures,
      role: "lead",
      assignedAt: tick(0),
    });
    const hintoffState = requireDraftResearcher(base, hintoff);
    const assignment = hintoffState.assignment;
    if (assignment === undefined) throw new Error("assignment missing");
    const lead = quoteResearcherContribution(base, content, hintoff, assignment);
    expect(lead.skillLevel).toBe(5);
    expect(lead.genericPercentagePoints).toBe(15);
    expect(lead.signatureRamp).toBe(0.25);

    // Hintoff's named Architecture signature is x1.05 at full strength, so
    // the four-week ramp lands a quarter of the five-point bonus each week.
    const expected = [1.0125, 1.025, 1.0375, 1.05];
    for (const [week, value] of expected.entries()) {
      const atWeek = mutable(base);
      setTick(atWeek, week);
      const synced = sync(atWeek, hintoff);
      const signature = Object.values(synced.modifiers).find(
        (modifier) =>
          modifier.source.kind === "researcher" &&
          modifier.target === programmeModifierTarget(architectures),
      );
      expect(signature?.value).toBeCloseTo(value, 10);
    }
  });

  it("combines generic and signature output without suppressing researcher stacking", () => {
    const draft = mutable(newState());
    employ(draft, hintoff, {
      kind: "capability-program",
      targetId: architectures,
      role: "lead",
      assignedAt: tick(0),
    });
    const state = sync(draft, hintoff);
    const output = calculateDomainOutput(
      state,
      content,
      state.run.playerLabId,
      architectures,
    );
    expect(output.starResearcherContributions[0]?.genericPercentagePoints).toBe(15);
    expect(output.starResearcherMultiplier).toBeCloseTo(1.15 * 1.0125, 10);

    const stacked = mutable(state);
    const target = programmeModifierTarget(architectures);
    for (const [id, modifier] of Object.entries(stacked.modifiers)) {
      if (modifier.source.kind === "researcher" && modifier.target === target) {
        delete stacked.modifiers[id as ModifierId];
      }
    }
    for (const [index, value] of [1.5, 1.5].entries()) {
      const id = `researcher-modifier:test/${String(index)}` as ModifierId;
      stacked.modifiers[id] = {
        id,
        source: { kind: "researcher", id: `test/${String(index)}` },
        labId: state.run.playerLabId,
        target,
        operation: "multiply",
        value,
        startsAt: stacked.run.tick,
        tags: [],
      };
    }
    const stack = resolveResearcherStack(stacked, target, 1);
    expect(stack.final).toBeCloseTo(2.25, 10);
  });

  it("keeps a named signature active across an unrelated programme assignment", () => {
    const draft = mutable(newState());
    employ(draft, hintoff, {
      kind: "safety-program",
      targetId: contentId("base:safety.alignment-control"),
      role: "lead",
      assignedAt: tick(0),
    });
    const state = sync(draft, hintoff);
    const architectureSignature = Object.values(state.modifiers).find(
      (modifier) =>
        modifier.source.kind === "researcher" &&
        modifier.target === programmeModifierTarget(architectures),
    );
    expect(architectureSignature).toBeDefined();
    expect(architectureSignature?.value).toBeGreaterThan(1);
  });

  it("keeps multi-area signatures active without an institutional assignment", () => {
    const draft = mutable(newState());
    employ(draft, benji, {
      kind: "capability-program",
      targetId: contentId("base:domain.reasoning-tools"),
      role: "lead",
      assignedAt: tick(0),
    });
    const state = sync(draft, benji);
    const reasoning = Object.values(state.modifiers).find(
      (modifier) =>
        modifier.target ===
          programmeModifierTarget(contentId("base:domain.reasoning-tools")) &&
        modifier.source.kind === "researcher",
    );
    const alignment = Object.values(state.modifiers).find(
      (modifier) =>
        modifier.target ===
          programmeModifierTarget(contentId("base:safety.alignment-control")) &&
        modifier.source.kind === "researcher",
    );
    expect(reasoning?.value).toBeCloseTo(1.0125, 10);
    expect(alignment?.value).toBeCloseTo(1.0125, 10);
  });

  it("allows only one lead for each programme", () => {
    const draft = mutable(newState());
    employ(draft, hintoff, {
      kind: "capability-program",
      targetId: architectures,
      role: "lead",
      assignedAt: tick(0),
    });
    employ(draft, benji, {
      kind: "safety-program",
      targetId: contentId("base:safety.alignment-control"),
      role: "lead",
      assignedAt: tick(0),
    });
    employ(draft, lemon, {
      kind: "capability-program",
      targetId: reinforcementAgency,
      role: "lead",
      assignedAt: tick(0),
    });

    expect(
      quoteResearcherAssignment(draft, content, draft.run.playerLabId, benji, {
        kind: "capability-program",
        targetId: architectures,
        role: "lead",
      }).blockers,
    ).toContain("That assignment already has a lead");
    expect(
      quoteResearcherAssignment(draft, content, draft.run.playerLabId, lemon, {
        kind: "safety-program",
        targetId: contentId("base:safety.alignment-control"),
        role: "lead",
      }).blockers,
    ).toContain("That assignment already has a lead");
  });

  it("lets two leads change places in one step", () => {
    const control = contentId("base:safety.alignment-control");
    const draft = mutable(newState());
    employ(draft, hintoff, {
      kind: "capability-program",
      targetId: architectures,
      role: "lead",
      assignedAt: tick(0),
    });
    employ(draft, benji, {
      kind: "safety-program",
      targetId: control,
      role: "lead",
      assignedAt: tick(0),
    });
    setTick(draft, 30);
    const { playerLabId } = draft.run;
    const field = {
      kind: "capability-program",
      targetId: architectures,
      role: "lead",
    } as const;
    const tx = createTransaction(draft);
    const quote = assignResearcher(tx, content, playerLabId, benji, field, true);
    expect(quote.blockers).toEqual([]);
    expect(quote.changesPlacesWith).toBe(hintoff);
    const { state } = tx.commit({ description: "change places" });
    expect(state.researchers[benji]?.assignment).toMatchObject(field);
    expect(state.researchers[hintoff]?.assignment).toEqual({
      kind: "safety-program",
      targetId: control,
      role: "lead",
      assignedAt: 30,
    });

    // Somebody without a field takes over, and the lead has none until one is found.
    const later = mutable(state);
    employ(later, lemon);
    const next = createTransaction(later);
    assignResearcher(next, content, playerLabId, lemon, field, true);
    const after = next.commit({ description: "take over" }).state;
    expect(after.researchers[lemon]?.assignment).toMatchObject(field);
    expect(after.researchers[benji]?.assignment).toBeUndefined();
  });

  it("halves ability and generic strength while a researcher is unhoused", () => {
    const draft = mutable(newState());
    employ(draft, hintoff, {
      kind: "capability-program",
      targetId: architectures,
      role: "lead",
      assignedAt: tick(0),
    });
    const hintoffState = requireDraftResearcher(draft, hintoff);
    hintoffState.housing = "unhoused";
    hintoffState.unhousedSince = tick(0);
    if (hintoffState.assignment === undefined) throw new Error("assignment missing");
    const contribution = quoteResearcherContribution(
      draft,
      content,
      hintoff,
      hintoffState.assignment,
    );
    expect(contribution.genericPercentagePoints).toBe(7.5);
    const state = sync(draft, hintoff);
    const signature = Object.values(state.modifiers).find(
      (modifier) => modifier.target === programmeModifierTarget(architectures),
    );
    expect(signature?.value).toBeCloseTo(1.00625, 10);
  });
});

describe("named research areas", () => {
  it("names an area for every programme effect, never a floating one", () => {
    // assignedProgramme/pairedProgramme FOLLOWED whatever the researcher led, so
    // 98 researchers rendered the same generic line AND stacked on the generic
    // lead bonus, which already pays up to +15% on that same programme. Every
    // effect now names the area it helps, whether or not the researcher leads it.
    const floating = Object.values(content.researchers.definitions).flatMap((d) =>
      [d.signature, d.passive]
        .flatMap((a) => a?.effects ?? [])
        .filter(
          (e) =>
            e.target === "assignedProgramme.researchOutput" ||
            e.target === "pairedProgramme.researchOutput",
        )
        .map(() => d.displayName),
    );
    expect(floating).toEqual([]);
  });

  it("keeps a two-area researcher's areas distinct and each worth a real bonus", () => {
    // Peter Abeter used two mutually-exclusive MODES: +10% if he led Robotics,
    // +6% if he led Reinforcement. A blanket value cap once flattened both to
    // the same number, which silently deleted the distinction between them.
    // Both areas stay separate effects. Their sizes can no longer differ: a
    // named programme bonus is capped at x1.05 (see roster-integrity) and a
    // shown bonus must be round, so x1.05 is the only value either can take.
    const abeter = Object.values(content.researchers.definitions).find(
      (d) => d.displayName === "Peter Abeter",
    );
    if (abeter === undefined) throw new Error("Peter Abeter missing");
    const areas = abeter.signature.effects.filter((e) =>
      e.target.endsWith(".researchOutput"),
    );
    expect(areas).toHaveLength(2);
    expect(new Set(areas.map((e) => e.target)).size).toBe(2);
    expect(areas.map((e) => [e.operation, e.value])).toEqual([
      ["multiply", 1.05],
      ["multiply", 1.05],
    ]);
  });
});

describe("always-on abilities without an assignment", () => {
  it("still produces live modifiers, on the researcher's strongest programme", () => {
    const state = mutable(newState());
    const researcher = Object.values(state.researchers).find(
      (candidate) =>
        content.researchers.definitions[candidate.definitionId]?.displayName ===
        "Ian Goodfriend",
    );
    if (researcher === undefined) throw new Error("fixture researcher missing");
    // Hired, housed, and deliberately NOT assigned to anything.
    researcher.employerLabId = state.run.playerLabId;
    researcher.employedAt = state.run.tick;
    researcher.status = "employed";
    researcher.housing = "housed";
    const lab = state.labs[state.run.playerLabId];
    if (lab === undefined) throw new Error("player lab missing");
    lab.roster.researcherIds.push(researcher.id);
    const synced = sync(state, researcher.id);
    const produced = Object.values(synced.modifiers).filter(
      (modifier) => modifier.source.kind === "researcher",
    );
    // Signature and passive both fire; the signature resolves to a programme
    // target rather than being silently dropped for want of an assignment.
    expect(produced.length).toBeGreaterThan(1);
    const programmeTargets = produced
      .map((modifier) => modifier.target)
      .filter((target) => target.startsWith("lab.research.program."));
    expect(programmeTargets.length).toBeGreaterThan(0);
    // Paired resolves to a DIFFERENT programme than the primary.
    expect(new Set(programmeTargets).size).toBe(programmeTargets.length);
  });
});
