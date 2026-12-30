import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type CompiledContent,
  type EventDefinition,
  type EventOptionDefinition,
  type EventEffectDefinition,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import { THROUGHPUT_TARGET } from "../../compute/flops.ts";
import { applyCommand } from "../../commands/apply.ts";
import type { GameCommand } from "../../commands/types.ts";
import { createNewGame } from "../../engine/create-new-game.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { resolveModifierValue } from "../../engine/modifier-resolver.ts";
import { createTransaction } from "../../engine/transaction.ts";
import {
  collectMandatoryTriggers,
  instantiateEvent,
  previewEventOption,
  resolveEventOption,
} from "../../events/event-engine.ts";
import { shownFlagLine } from "../../events/shown-effect.ts";
import { addBaselineModelsForTest } from "../../model/fixture.ts";
import type { AnomalyId, EvaluationId, EventInstanceId, LabId } from "../../model/ids.ts";
import { gameStateSchema } from "../../model/schema.ts";
import { calendarFromTick, type GameState } from "../../model/state.ts";
import { rating, tick } from "../../model/units.ts";
import type { RandomOracle } from "../../random/oracle.ts";
import { seed128 } from "../../random/seed.ts";
import {
  calculateRivalProgrammeMultiplier,
  calculateRivalProgressMultiplier,
  calculateRivalResearchPace,
} from "../../rivals/pacing.ts";
import {
  projectPact,
  projectPactNews,
  projectSecrets,
} from "../../selectors/pact-view.ts";
import {
  PACT_GAP_WEEKS,
  PACT_RUNNING_FLAG,
  PACT_TAG,
  PACT_TERMS,
  RIVAL_CAUGHT_AFTER_WEEKS,
  endPact,
  pactOptionNotes,
  rivalKeepsWordChance,
  updatePactWeekly,
  withdrawOvertakenOffer,
} from "../pact.ts";
import {
  QUIET_AFTER_SPEAKING_WEEKS,
  SECRETS,
  SECRET_GRACE_WEEKS,
  SECRET_TAG,
  SERIOUS_WARNING,
  comesInsideChance,
  keepingItIsASecret,
  labSecrets,
  ownUpToSecret,
  quoteOwnUp,
  speakingUpRule,
  updateWhistleblowingWeekly,
  weeklySpeakUpChance,
} from "../whistleblowers.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);
const FIRST = contentId("base:event.rival.pact-first");
const SECOND = contentId("base:event.rival.pact-second");
const CAUGHT = contentId("base:event.rival.pact-rival-caught");
const FOUND_OUT = contentId("base:event.rival.pact-found-out");
const PACT_INSIDE = contentId("base:event.people.pact-inside");
const INSIDE = contentId("base:event.people.whistle-inside");
const OUTSIDE = contentId("base:event.people.whistle-outside");
const TURTLE = contentId("base:event.research.adversarial-turtle");
const SPEAKING_UP = contentId("base:event.people.speaking-up");
const START = 620;
const CAPABILITY = "lab.research.capability.output";

type Tx = ReturnType<typeof createTransaction>;
type EventId = typeof FIRST;

/** Every draw is `draw`, so 0 always happens and 0.999 never does; `route` is one of them. */
function oracle(draw: number, route = draw): RandomOracle {
  return {
    uniform: (key) => (key.segments.includes("route") ? route : draw),
    integer: (_key, minimum) => minimum,
    triangular: (_key, minimum) => minimum,
    weighted: (_key, weights) => Object.keys(weights)[0] as never,
    shuffle: (_key, values) => [...values],
  };
}

function definition(id: EventId): EventDefinition {
  const found = content.events.definitions[id];
  if (found === undefined) throw new Error(`Event ${id} missing`);
  return found;
}

function option(id: EventId, optionId: string): EventOptionDefinition {
  const found = definition(id).options.find((candidate) => candidate.id === optionId);
  if (found === undefined) throw new Error(`Option ${optionId} missing`);
  return found;
}

/** A Standard game in week 620, with a world at the first pact's level. */
function game(change: (draft: DeepMutable<GameState>) => void = () => undefined): Tx {
  const draft = structuredClone(
    addBaselineModelsForTest(
      createNewGame(
        {
          seed: seed128("0123456789abcdef0123456789abcdef"),
          difficultyId: contentId("base:difficulty.standard"),
          leaderId: contentId("base:leader.sam-altmann"),
          mandateId: contentId("base:mandate.build-the-science"),
        },
        content,
      ),
      content,
    ),
  ) as DeepMutable<GameState>;
  for (const model of Object.values(draft.models)) {
    for (const key of Object.keys(
      model.trueCapability,
    ) as (keyof typeof model.trueCapability)[]) {
      model.trueCapability[key] = rating(80);
    }
  }
  setWeek(draft, START);
  change(draft);
  return createTransaction(draft);
}

function setWeek(draft: DeepMutable<GameState>, week: number): void {
  draft.run.tick = tick(week);
  draft.run.calendar = calendarFromTick(draft.run.tick);
}

function goTo(tx: Tx, week: number): void {
  tx.update((draft) => {
    setWeek(draft, week);
  });
}

function flags(tx: Tx): Readonly<Record<string, unknown>> {
  return player(tx).flags;
}

function player(tx: Tx): GameState["labs"][LabId] {
  const state = tx.read();
  const lab = state.labs[state.run.playerLabId];
  if (lab === undefined) throw new Error("Player lab missing");
  return lab;
}

function rivals(tx: Tx): readonly LabId[] {
  return Object.keys(tx.read().world.rivals) as LabId[];
}

/** Opens an event as if it were due, whatever its era, and answers it. */
function answer(
  tx: Tx,
  id: EventId,
  optionId: string,
  draw = 0,
  modelName?: string,
): void {
  const { exclusions: _exclusions, ...rest } = definition(id);
  const open: CompiledContent = {
    ...content,
    events: {
      ...content.events,
      definitions: {
        ...content.events.definitions,
        [id]: { ...rest, phase: "any", unique: false, prerequisites: { type: "always" } },
      },
    },
  };
  const instanceId = instantiateEvent(
    tx,
    open,
    id,
    {
      source: "mandatory",
      triggerKey: `test:${id}:${String(tx.read().run.tick)}`,
      tokens: {
        SECRET: "the canteen has a second menu",
        ...(modelName === undefined ? {} : { MODEL_NAME: modelName }),
      },
    },
    oracle(draw),
  );
  resolveEventOption(tx, open, instanceId, optionId);
}

function due(tx: Tx): readonly string[] {
  return collectMandatoryTriggers(tx.read(), content)
    .filter(({ triggerKey }) => /^(?:pact|whistleblower)/.test(triggerKey))
    .map(({ definitionId }) => definitionId);
}

function pact(tx: Tx): NonNullable<GameState["world"]["pacingPact"]> {
  const found = tx.read().world.pacingPact;
  if (found === undefined) throw new Error("No pact on record");
  return found;
}

/** The player's capability research, where 1 is what it was before any pact. */
function effectOf(tx: Tx, target: string): number {
  const value = (state: GameState): number =>
    resolveModifierValue(state, target, 1).final;
  return value(tx.read()) / value(game().read());
}
const capability = (tx: Tx): number => effectOf(tx, CAPABILITY);
const throughput = (tx: Tx): number => effectOf(tx, THROUGHPUT_TARGET);

/** Hides one thing: the toaster. */
function hideTheToaster(tx: Tx): void {
  answer(tx, TURTLE, "fix-quietly");
}

function setCandour(value: number): (draft: DeepMutable<GameState>) => void {
  return (draft) => {
    const lab = draft.labs[draft.run.playerLabId];
    if (lab !== undefined) lab.organisation.hiddenInternalCandour = rating(value);
  };
}

/** Opens every event that is due, and leaves it on the player's desk. */
function openDue(tx: Tx): readonly EventInstanceId[] {
  return collectMandatoryTriggers(tx.read(), content)
    .filter(({ triggerKey }) => /^(?:pact|whistleblower)/.test(triggerKey))
    .map(({ definitionId, triggerKey, tokens }) =>
      instantiateEvent(
        tx,
        content,
        definitionId,
        { source: "mandatory", triggerKey, tokens },
        oracle(0),
      ),
    );
}

function statusOf(tx: Tx, id: EventInstanceId | undefined): string | undefined {
  return id === undefined ? undefined : tx.read().eventInstances[id]?.status;
}

/** Everything a pact event can pay or charge. */
function standing(tx: Tx): readonly unknown[] {
  const { politics, aura, safety, organisation } = player(tx);
  return [
    politics.governmentTrust,
    aura.spendable,
    safety.safetyCulture,
    organisation.hiddenInternalCandour,
    Object.keys(tx.read().modifiers).length,
    tx.read().decisionMemories.length,
  ];
}

function notes(tx: Tx): readonly string[] {
  return tx
    .read()
    .decisionLog.filter(({ source }) => source?.id === "ambient:pact")
    .map(({ summary }) => summary);
}

function startCountdown(tx: Tx): void {
  const [labId] = rivals(tx);
  if (labId === undefined) throw new Error("No rivals");
  tx.update((draft) => {
    const rival = draft.world.rivals[labId];
    if (rival === undefined) return;
    rival.candidateCountdown = { status: "active" } as NonNullable<
      typeof rival.candidateCountdown
    >;
  });
}

describe("the pact's text and the pact's rules", () => {
  it("slows the player on the button exactly as long and as much as the rivals", () => {
    for (const [index, id] of [FIRST, SECOND].entries()) {
      const terms = PACT_TERMS[index];
      const slowed = option(id, "agree").immediateEffects.find(
        (effect) => effect.kind === "add-modifier" && effect.target === CAPABILITY,
      );
      expect(slowed).toMatchObject({
        operation: "multiply",
        value: terms?.rivalPace,
        durationWeeks: terms?.weeks,
        tags: [PACT_TAG],
      });
    }
  });

  it("has words for every secret in the game, and a secret for all its words", () => {
    const tagged = new Set<string>();
    for (const { options } of Object.values(content.events.definitions)) {
      for (const { memories, checks } of options) {
        const hidden = memories.filter((memory) => memory.tags.includes(SECRET_TAG));
        // An option that may leak at once is a secret only where it did not.
        if (hidden.length > 0) expect(checks).toEqual([]);
        for (const memory of [
          ...hidden,
          ...checks.flatMap((check) =>
            check.outcomes.flatMap((outcome) =>
              outcome.memories.filter((candidate) => candidate.tags.includes(SECRET_TAG)),
            ),
          ),
        ]) {
          tagged.add(memory.key);
        }
      }
    }
    expect([...tagged].sort()).toEqual(Object.keys(SECRETS).sort());
  });

  it("never mentions a pact or a secret that is already over", () => {
    for (const id of [FOUND_OUT, PACT_INSIDE, INSIDE, OUTSIDE]) {
      for (const { immediateEffects } of definition(id).options) {
        expect(
          immediateEffects.some(
            (effect) => effect.kind === "set-flag" && effect.flag === "whistle:answer",
          ),
        ).toBe(true);
      }
    }
  });
});

describe("the pact", () => {
  it("is offered once the world is ready, and again after a rest", () => {
    const tx = game();
    expect(due(tx)).toEqual([FIRST]);
    answer(tx, FIRST, "refuse");
    expect(pact(tx).active).toBeUndefined();
    expect(due(tx)).toEqual([]);
    goTo(tx, START + PACT_GAP_WEEKS - 1);
    expect(due(tx)).toEqual([]);
    goTo(tx, START + PACT_GAP_WEEKS);
    expect(due(tx)).toEqual([SECOND]);
    answer(tx, SECOND, "refuse");
    goTo(tx, START + 10 * PACT_GAP_WEEKS);
    expect(due(tx)).toEqual([]);
  });

  it("slows the rivals that keep their word, and only their research", () => {
    const tx = game();
    const before = rivals(tx).map((labId) =>
      calculateRivalResearchPace(tx.read(), labId),
    );
    const [aRival] = rivals(tx) as [LabId];
    const programme = calculateRivalProgrammeMultiplier(tx.read(), aRival);
    answer(tx, FIRST, "agree");
    tx.update((draft) => {
      const [first] = draft.world.pacingPact?.active?.rivals ?? [];
      for (const rival of draft.world.pacingPact?.active?.rivals ?? []) {
        rival.keeping = rival === first;
      }
    });
    const [keeper] = pact(tx).active?.rivals ?? [];
    for (const [index, labId] of rivals(tx).entries()) {
      expect(calculateRivalResearchPace(tx.read(), labId)).toBeCloseTo(
        (before[index] ?? 0) * (labId === keeper?.labId ? 0.6 : 1),
      );
    }
    expect(calculateRivalProgrammeMultiplier(tx.read(), aRival)).toBe(programme);
    expect(capability(tx)).toBeCloseTo(0.6);
  });

  it("lets every rival decide for itself, from its character", () => {
    const tx = game();
    const chances = rivals(tx).map((labId) => rivalKeepsWordChance(tx.read(), labId));
    expect(new Set(chances).size).toBeGreaterThan(1);
    for (const chance of chances) {
      expect(chance).toBeGreaterThanOrEqual(0.15);
      expect(chance).toBeLessThanOrEqual(0.95);
    }
  });

  it("says who kept it when it is over, if the lab knows its rivals well enough", () => {
    const ending = (watchful: number, keeping: (index: number) => boolean) => {
      const tx = game();
      answer(tx, FIRST, "agree");
      tx.update((draft) => {
        const lab = draft.labs[draft.run.playerLabId];
        if (lab === undefined) throw new Error("Player lab missing");
        lab.safety.securityPosture = rating(watchful);
        lab.politics.governmentTrust = rating(watchful);
        for (const [index, rival] of (
          draft.world.pacingPact?.active?.rivals ?? []
        ).entries()) {
          rival.keeping = keeping(index);
        }
      });
      goTo(tx, START + 26);
      updatePactWeekly(tx, content, oracle(0.999));
      const note = tx.read().decisionLog.at(-1)?.summary ?? "";
      // The player gave up half a year of research for this, so it is news for a while.
      expect(projectPactNews(tx.read())?.text).toBe(note);
      goTo(tx, START + 26 + 9);
      expect(projectPactNews(tx.read())).toBeUndefined();
      return note;
    };
    expect(ending(5, () => true)).toContain("You never found out who else slowed down");
    expect(ending(100, () => true)).toContain("all of them kept their word");
    expect(ending(100, () => false)).toContain("none of them slowed down");
    expect(ending(100, (index) => index > 0)).toMatch(
      /\w+ kept their word\. \w+ never slowed down, and sent the nicest card\./,
    );
  });

  it("ends in other words the second time", () => {
    const endings: Readonly<Record<string, (tx: Tx) => void>> = {
      "runs its course": (tx) => {
        goTo(tx, pact(tx).active?.endsAt ?? 0);
        updatePactWeekly(tx, content, oracle(0.999));
      },
      "is left": (tx) => endPact(tx, "player-left"),
      "falls apart": (tx) => endPact(tx, "fell-apart"),
      "is overtaken": (tx) => endPact(tx, "overtaken"),
    };
    const watchfulness = [5, 100];
    const answers = ["agree", "sign-only"];
    const whoKeepsIt: readonly ((index: number) => boolean)[] = [
      () => true,
      () => false,
      (index) => index > 0,
    ];
    for (const end of Object.values(endings)) {
      for (const watchful of watchfulness) {
        for (const signed of answers) {
          for (const keeps of whoKeepsIt) {
            const tx = game();
            const signAndEnd = (trigger: EventId): string => {
              answer(tx, trigger, signed);
              tx.update((draft) => {
                const lab = draft.labs[draft.run.playerLabId];
                if (lab === undefined) throw new Error("Player lab missing");
                lab.safety.securityPosture = rating(watchful);
                lab.politics.governmentTrust = rating(watchful);
                for (const [index, rival] of (
                  draft.world.pacingPact?.active?.rivals ?? []
                ).entries()) {
                  rival.keeping = keeps(index);
                }
              });
              end(tx);
              return notes(tx).at(-1) ?? "";
            };
            const first = signAndEnd(FIRST);
            goTo(tx, pact(tx).nextOfferAt);
            const second = signAndEnd(SECOND);
            expect(notes(tx)).toHaveLength(2);
            const sentences = (note: string): readonly string[] =>
              note.split(/(?<=[.!?]) /);
            for (const sentence of sentences(second)) {
              expect(sentences(first)).not.toContain(sentence);
            }
          }
        }
      }
    }
  });

  it("runs its course, then gives everybody their speed back", () => {
    const tx = game();
    answer(tx, FIRST, "agree");
    goTo(tx, START + 25);
    updatePactWeekly(tx, content, oracle(0.999));
    expect(pact(tx).active).toBeDefined();
    goTo(tx, START + 26);
    updatePactWeekly(tx, content, oracle(0.999));
    expect(pact(tx).active).toBeUndefined();
    expect(pact(tx).last).toEqual({ endedAt: START + 26, how: "ran-its-course" });
    expect(pact(tx).nextOfferAt).toBe(START + 26 + PACT_GAP_WEEKS);
    expect(capability(tx)).toBeCloseTo(1);
    for (const labId of rivals(tx)) {
      expect(calculateRivalResearchPace(tx.read(), labId)).toBe(
        calculateRivalProgressMultiplier(tx.read()),
      );
    }
  });

  it("ends when a rival has a candidate, and is not offered during the race", () => {
    const tx = game();
    answer(tx, FIRST, "agree");
    startCountdown(tx);
    updatePactWeekly(tx, content, oracle(0.999));
    expect(pact(tx).last?.how).toBe("overtaken");
    expect(capability(tx)).toBeCloseTo(1);

    const racing = game();
    startCountdown(racing);
    expect(due(racing)).toEqual([]);
  });

  it("is taken back when the race starts before the player answers", () => {
    const tx = game();
    const [offer] = openDue(tx);
    withdrawOvertakenOffer(tx);
    expect(statusOf(tx, offer)).toBe("unresolved");

    const before = standing(tx);
    startCountdown(tx);
    withdrawOvertakenOffer(tx);
    expect(statusOf(tx, offer)).toBe("invalidated");
    expect(standing(tx)).toEqual(before);
    expect(notes(tx)).toHaveLength(1);
    // Once is enough: later weeks of the race have nothing left to take back.
    withdrawOvertakenOffer(tx);
    expect(notes(tx)).toHaveLength(1);
    expect(pact(tx).answered).toBe(1);

    // The race comes to nothing, and after a rest the labs try again.
    tx.update((draft) => {
      for (const rival of Object.values(draft.world.rivals)) {
        delete rival.candidateCountdown;
      }
    });
    goTo(tx, START + PACT_GAP_WEEKS - 1);
    expect(due(tx)).toEqual([]);
    goTo(tx, START + PACT_GAP_WEEKS);
    expect(due(tx)).toEqual([SECOND]);
  });

  it("cannot be left once it is over", () => {
    const tx = game();
    answer(tx, FIRST, "sign-only");
    goTo(tx, START + 26);
    updatePactWeekly(tx, content, oracle(0.999));
    const ended = pact(tx).last;
    const told = notes(tx);
    endPact(tx, "player-left");
    answer(tx, FOUND_OUT, "leave-pact");
    expect(pact(tx).last).toEqual(ended);
    expect(notes(tx)).toEqual(told);
  });

  it("leaves the player at full speed when the player only pretends", () => {
    const tx = game();
    const culture = player(tx).safety.safetyCulture;
    answer(tx, FIRST, "sign-only");
    expect(capability(tx)).toBeCloseTo(1);
    expect(pact(tx).active?.player).toBe("pretending");
    expect(player(tx).safety.safetyCulture).toBe(culture - 10);
    expect(labSecrets(tx.read())).toMatchObject([{ livePact: true, weight: 9 }]);
    // Culture recovers to its floor in weeks, so the floor has to sink as well.
    expect(
      resolveModifierValue(tx.read(), "lab.organisation.safetyCultureFloor", 50).final,
    ).toBe(35);
  });

  it("makes a finished lie an ordinary secret", () => {
    const tx = game();
    answer(tx, FIRST, "sign-only");
    goTo(tx, START + 26);
    updatePactWeekly(tx, content, oracle(0.999));
    expect(labSecrets(tx.read())).toMatchObject([{ livePact: false, weight: 3 }]);
  });

  it("says which of two pacts a secret is about", () => {
    const tx = game();
    answer(tx, FIRST, "sign-only");
    goTo(tx, START + 26);
    updatePactWeekly(tx, content, oracle(0.999));
    goTo(tx, START + 26 + PACT_GAP_WEEKS);
    answer(tx, SECOND, "sign-only");
    const [first, second] = labSecrets(tx.read()).map(({ text }) => text);
    expect(first).toBe(SECRETS["pact.pretended"]?.text);
    expect(second).toContain("the second pact");
  });
});

describe("a rival that breaks the pact", () => {
  function withACheat(): Tx {
    const tx = game();
    answer(tx, FIRST, "agree");
    tx.update((draft) => {
      for (const rival of draft.world.pacingPact?.active?.rivals ?? []) {
        rival.keeping = false;
      }
    });
    goTo(tx, START + RIVAL_CAUGHT_AFTER_WEEKS);
    updatePactWeekly(tx, content, oracle(0));
    return tx;
  }

  it("comes out once, and only when somebody is cheating", () => {
    const tx = withACheat();
    expect(due(tx)).toEqual([CAUGHT]);
    answer(tx, CAUGHT, "keep-your-word");
    updatePactWeekly(tx, content, oracle(0));
    expect(due(tx)).toEqual([]);
    expect(flags(tx)["pact:rival-caught"]).toBeUndefined();

    const honest = game();
    answer(honest, FIRST, "agree");
    honest.update((draft) => {
      for (const rival of draft.world.pacingPact?.active?.rivals ?? []) {
        rival.keeping = true;
      }
    });
    goTo(honest, START + RIVAL_CAUGHT_AFTER_WEEKS);
    updatePactWeekly(honest, content, oracle(0));
    expect(due(honest)).toEqual([]);
  });

  it("is not found out when the pact is as good as over", () => {
    const tx = withACheat();
    tx.update((draft) => {
      const active = draft.world.pacingPact?.active;
      if (active !== undefined) delete active.rivalCaught;
      delete draft.labs[draft.run.playerLabId]?.flags["pact:rival-caught"];
    });
    goTo(tx, START + 26 - 3);
    updatePactWeekly(tx, content, oracle(0));
    expect(due(tx)).toEqual([]);
  });

  it("says on the button and afterwards that being shamed slows every rival down", () => {
    const tx = withACheat();
    const [news] = openDue(tx);
    if (news === undefined) throw new Error("No news");
    const lines = (effects: readonly EventEffectDefinition[]) =>
      effects.map(shownFlagLine);
    const slower = "Every rival slows down until the pact ends";
    const [stakes] = previewEventOption(tx.read(), content, news, "show-everyone").stakes;
    expect(lines(stakes?.well ?? [])).toEqual([slower]);
    expect(lines(stakes?.badly ?? [])).toEqual([undefined]);
  });

  it("is old news once the pact is over", () => {
    const tx = withACheat();
    const [news] = openDue(tx);
    const before = standing(tx);
    goTo(tx, START + 26);
    updatePactWeekly(tx, content, oracle(0.999));
    expect(statusOf(tx, news)).toBe("invalidated");
    // Only the pact's own two effects are gone.
    expect(standing(tx)).toEqual(
      before.map((value, index) => (index === 4 ? Number(value) - 2 : value)),
    );

    // Leaving over it is an answer, not something to take back.
    const left = withACheat();
    const [open] = openDue(left);
    if (open === undefined) throw new Error("No news");
    resolveEventOption(left, content, open, "leave");
    expect(statusOf(left, open)).toBe("resolved");
    expect(left.read().eventInstances[open]?.invalidationReason).toBeUndefined();
  });

  it("slows down after all if it can be shamed, and shrugs if it cannot", () => {
    const shamed = withACheat();
    answer(shamed, CAUGHT, "show-everyone", 0);
    expect(pact(shamed).active?.rivals.every((rival) => rival.keeping)).toBe(true);

    const shameless = withACheat();
    answer(shameless, CAUGHT, "show-everyone", 0.9);
    expect(pact(shameless).active?.rivals.some((rival) => rival.keeping)).toBe(false);
  });

  it("frees the player too, if the player says so", () => {
    const tx = withACheat();
    answer(tx, CAUGHT, "leave");
    expect(pact(tx).last?.how).toBe("player-left");
    // The player did that, so it is no news to them.
    expect(projectPactNews(tx.read())).toBeUndefined();
    expect(capability(tx)).toBeCloseTo(1);
  });
});

describe("whistleblowers", () => {
  it("stay quiet while there is nothing to say, or it is too new", () => {
    const tx = game();
    updateWhistleblowingWeekly(tx, oracle(0));
    expect(due(tx)).toEqual([FIRST]);
    hideTheToaster(tx);
    goTo(tx, START + SECRET_GRACE_WEEKS - 1);
    updateWhistleblowingWeekly(tx, oracle(0));
    expect(player(tx).organisation.whistleblowing).toBeUndefined();
  });

  it("come to the player first where people speak freely, and go outside where not", () => {
    for (const [candour, id] of [
      [90, INSIDE],
      [10, OUTSIDE],
    ] as const) {
      const tx = game(setCandour(candour));
      hideTheToaster(tx);
      goTo(tx, START + SECRET_GRACE_WEEKS);
      updateWhistleblowingWeekly(tx, oracle(0, 0.5));
      expect(due(tx)).toContain(id);
    }
    expect(comesInsideChance(game(setCandour(90)).read())).toBeCloseTo(0.9);
    expect(comesInsideChance(game(setCandour(0)).read())).toBeCloseTo(0.05);
  });

  it("tell the event what they know", () => {
    const tx = game();
    hideTheToaster(tx);
    goTo(tx, START + SECRET_GRACE_WEEKS);
    updateWhistleblowingWeekly(tx, oracle(0));
    const [trigger] = collectMandatoryTriggers(tx.read(), content).filter(
      ({ definitionId }) => definitionId === INSIDE,
    );
    expect(trigger?.tokens).toEqual({
      SECRET: SECRETS["research.adversarial-turtle.fixed"]?.text,
    });
  });

  it("are heard once for each secret, unless they are asked to keep quiet", () => {
    const tx = game();
    hideTheToaster(tx);
    goTo(tx, START + SECRET_GRACE_WEEKS);
    updateWhistleblowingWeekly(tx, oracle(0));
    const chance = weeklySpeakUpChance(tx.read());
    answer(tx, INSIDE, "keep-it-quiet");
    expect(labSecrets(tx.read())).toHaveLength(1);
    expect(weeklySpeakUpChance(tx.read())).toBeGreaterThan(chance);
    expect(Object.keys(flags(tx)).filter((flag) => flag.startsWith("whistle:"))).toEqual(
      [],
    );

    const again = tx.read().run.tick + QUIET_AFTER_SPEAKING_WEEKS;
    goTo(tx, again - 1);
    updateWhistleblowingWeekly(tx, oracle(0));
    expect(player(tx).organisation.whistleblowing?.pending).toBeUndefined();
    goTo(tx, again);
    updateWhistleblowingWeekly(tx, oracle(0));
    expect(player(tx).organisation.whistleblowing?.pending).toBeDefined();
    answer(tx, OUTSIDE, "admit-it");
    expect(labSecrets(tx.read())).toEqual([]);
    expect(weeklySpeakUpChance(tx.read())).toBe(0);
  });

  it("follow the lab's latest rule about speaking up", () => {
    const tx = game();
    hideTheToaster(tx);
    const [chance, inside] = [
      weeklySpeakUpChance(tx.read()),
      comesInsideChance(tx.read()),
    ];
    answer(tx, SPEAKING_UP, "outside-line");
    expect(speakingUpRule(tx.read())).toBe("protected");
    expect(weeklySpeakUpChance(tx.read())).toBeCloseTo(chance * 1.5);
    expect(comesInsideChance(tx.read())).toBeGreaterThan(inside);
    goTo(tx, START + 1);
    answer(tx, SPEAKING_UP, "reminder");
    expect(speakingUpRule(tx.read())).toBe("silenced");
    expect(weeklySpeakUpChance(tx.read())).toBeCloseTo(chance * 0.6);
    expect(comesInsideChance(tx.read())).toBeLessThan(inside);
  });

  it("wait while a Deployment Crisis is on", () => {
    const tx = game();
    hideTheToaster(tx);
    goTo(tx, START + SECRET_GRACE_WEEKS);
    const [secret] = labSecrets(tx.read());
    const stage = (name: string): void => {
      tx.update((draft) => {
        draft.endgame = { stage: name } as typeof draft.endgame;
      });
    };
    stage("confirmation");
    updateWhistleblowingWeekly(tx, oracle(0));
    expect(player(tx).organisation.whistleblowing).toBeUndefined();
    expect(quoteOwnUp(tx.read(), secret?.id ?? "").blocker).toContain(
      "until the Deployment Crisis is over",
    );

    // A model that waits to be nominated can wait for a year, and it is no crisis.
    stage("candidate-activation");
    expect(quoteOwnUp(tx.read(), secret?.id ?? "").blocker).toBeUndefined();
    updateWhistleblowingWeekly(tx, oracle(0));
    expect(player(tx).organisation.whistleblowing?.pending).toBeDefined();
    expect(due(tx)).toHaveLength(1);
  });

  it("say which model it is about when the same thing is hidden again", () => {
    const LATE = contentId("base:event.autonomy.late-experiments");
    const tx = game();
    answer(tx, LATE, "file-it", 0, "Gronk-27");
    goTo(tx, START + 70);
    answer(tx, LATE, "file-it", 0, "Gronk-28");
    const texts = labSecrets(tx.read()).map(({ text }) => text);
    expect(texts[0]).toBe(SECRETS["autonomy.late-experiments.filed"]?.text);
    expect(texts[1]).toContain("Gronk-28");
    expect(new Set(texts).size).toBe(2);
  });
});

describe("a warning about the model on sale", () => {
  /** Puts a model on sale and waves away one warning about it for each severity. */
  function selling(...severities: readonly number[]): Tx {
    return game((draft) => {
      const lab = draft.labs[draft.run.playerLabId];
      const model = Object.values(draft.models).find(
        ({ ownerLabId }) => ownerLabId === draft.run.playerLabId,
      );
      if (lab === undefined || model === undefined) throw new Error("No player model");
      lab.models.commercialModelId = model.id;
      model.deployment.policy = "open-api";
      model.deployment.changedAt = tick(START - 10);
      model.anomalies = severities.map((severity, index) => {
        const id = `anomaly:test:${String(index)}` as AnomalyId;
        draft.anomalies[id] = {
          id,
          ownerLabId: draft.run.playerLabId,
          modelId: model.id,
          sourceEvaluationId: "evaluation:test" as EvaluationId,
          underlyingCase: "alignment",
          observationCount: 1,
          createdAt: tick(START - 30),
          trueSeverity: rating(severity),
          observedSeverity: rating(severity),
          status: "dismissed",
          resolvedAt: tick(START - 20),
        };
        return id;
      });
    });
  }

  it("counts as serious where the evaluation screen says serious", () => {
    expect(
      content.evaluations.investigation.bands.find(({ label }) => label === "Serious")
        ?.minimumObservedSeverity,
    ).toBe(SERIOUS_WARNING);
  });

  it("is a secret once it is serious, waved away and on sale", () => {
    expect(labSecrets(selling(49).read())).toEqual([]);
    const [one] = labSecrets(selling(50).read());
    expect(one).toMatchObject({ weight: 2, since: START - 10, livePact: false });
    expect(one?.text).toMatch(/^a serious warning about .+ was waved away$/);
    const [several, ...others] = labSecrets(selling(60, 70, 80, 90).read());
    expect(others).toEqual([]);
    expect(several?.weight).toBe(6);
    expect(several?.text).toMatch(/^serious warnings about .+ were waved away$/);
  });

  it("is no secret if it was looked into, or if nobody can buy the model", () => {
    const tx = selling(60);
    tx.update((draft) => {
      for (const anomaly of Object.values(draft.anomalies)) anomaly.status = "resolved";
    });
    expect(labSecrets(tx.read())).toEqual([]);
    const kept = selling(60);
    kept.update((draft) => {
      for (const model of Object.values(draft.models)) {
        model.deployment.policy = "internal-only";
      }
    });
    expect(labSecrets(kept.read())).toEqual([]);
  });

  it("comes out in the words it had, even if the model has been replaced since", () => {
    const tx = selling(60);
    const [secret] = labSecrets(tx.read());
    updateWhistleblowingWeekly(tx, oracle(0));
    tx.update((draft) => {
      const lab = draft.labs[draft.run.playerLabId];
      if (lab !== undefined) delete lab.models.commercialModelId;
      for (const model of Object.values(draft.models)) {
        model.deployment.policy = "internal-only";
      }
    });
    expect(labSecrets(tx.read())).toEqual([]);
    const triggers = collectMandatoryTriggers(tx.read(), content);
    expect(triggers.find(({ definitionId }) => definitionId === INSIDE)?.tokens).toEqual({
      SECRET: secret?.text,
    });
    answer(tx, INSIDE, "tell-everybody");
    expect(player(tx).organisation.whistleblowing?.pending).toBeUndefined();
  });

  it("costs less to own up to than to read about, however many there were", () => {
    const tx = selling(60, 70, 80, 90);
    const [secret] = labSecrets(tx.read());
    expect(quoteOwnUp(tx.read(), secret?.id ?? "").auraCost).toBe(9);
    ownUpToSecret(tx, secret?.id ?? "");
    expect(labSecrets(tx.read())).toEqual([]);
  });
});

describe("a whistleblower about the pact", () => {
  function pretending(draw: number, candour: number): Tx {
    const tx = game(setCandour(candour));
    answer(tx, FIRST, "sign-only");
    goTo(tx, START + SECRET_GRACE_WEEKS);
    updateWhistleblowingWeekly(tx, oracle(draw));
    return tx;
  }

  it("brings its own event, inside or outside", () => {
    const inside = pretending(0, 60);
    expect(due(inside)).toEqual([PACT_INSIDE]);
    inside.update((draft) => {
      const lab = draft.labs[draft.run.playerLabId];
      if (lab === undefined) return;
      delete lab.flags["whistle:inside"];
      lab.flags["whistle:outside"] = true;
    });
    expect(due(inside)).toEqual([FOUND_OUT]);
  });

  it("can end with the pact kept at last, or over", () => {
    const kept = pretending(0, 60);
    answer(kept, PACT_INSIDE, "keep-your-word");
    expect(pact(kept).active?.player).toBe("keeping");
    // The rest of the pact at the pact's own pace, and not a week longer.
    expect(capability(kept)).toBeCloseTo(0.6);
    goTo(kept, START + 25);
    expect(capability(kept)).toBeCloseTo(0.6);
    goTo(kept, START + 26);
    updatePactWeekly(kept, content, oracle(0.999));
    expect(capability(kept)).toBeCloseTo(1);
    expect(labSecrets(kept.read())).toEqual([]);

    const over = pretending(0, 60);
    answer(over, FOUND_OUT, "leave-pact");
    expect(pact(over).last?.how).toBe("player-left");
    expect(labSecrets(over.read())).toEqual([]);
  });

  it("takes the player's GPUs instead once its capability research is finished", () => {
    const tx = pretending(0, 60);
    tx.update((draft) => {
      const domains = draft.labs[draft.run.playerLabId]?.research.domains ?? {};
      for (const domain of Object.values(domains)) domain.level = rating(100);
    });
    const [slowDown] = content.events.definitions[PACT_INSIDE]?.options ?? [];
    if (slowDown === undefined) throw new Error("option missing");
    expect(pactOptionNotes(tx.read(), slowDown)).toContainEqual(
      expect.stringContaining("your GPUs get 20% less done"),
    );
    answer(tx, PACT_INSIDE, "keep-your-word");
    expect(capability(tx)).toBeCloseTo(1);
    expect(throughput(tx)).toBeCloseTo(0.8);
    goTo(tx, START + 26);
    updatePactWeekly(tx, content, oracle(0.999));
    expect(throughput(tx)).toBeCloseTo(1);
  });

  it("keeps a second offer to slow down away while the pact runs", () => {
    const tx = pretending(0, 60);
    const flags = () => tx.read().labs[tx.read().run.playerLabId]?.flags ?? {};
    expect(flags()).toHaveProperty(PACT_RUNNING_FLAG, true);
    endPact(tx, "ran-its-course");
    expect(flags()).not.toHaveProperty(PACT_RUNNING_FLAG);
  });

  it("slows the player for all that is left of the longer second pact", () => {
    const tx = pretending(0, 60);
    answer(tx, PACT_INSIDE, "one-more-month");
    endPact(tx, "ran-its-course");
    answer(tx, SECOND, "sign-only");
    // The first lie is an old one now, and only the second is being told today.
    expect(labSecrets(tx.read()).map(({ livePact }) => livePact)).toEqual([false, true]);
    const signed = tx.read().run.tick;
    goTo(tx, signed + 5);
    answer(tx, PACT_INSIDE, "keep-your-word");
    goTo(tx, signed + 51);
    updatePactWeekly(tx, content, oracle(0.999));
    expect(capability(tx)).toBeCloseTo(0.5);
    goTo(tx, signed + 52);
    updatePactWeekly(tx, content, oracle(0.999));
    expect(capability(tx)).toBeCloseTo(1);
  });

  it("can be argued with, which sometimes works", () => {
    const lucky = pretending(0, 60);
    answer(lucky, FOUND_OUT, "question-the-chart", 0);
    expect(pact(lucky).active?.player).toBe("pretending");
    expect(labSecrets(lucky.read())).toHaveLength(1);

    const unlucky = pretending(0, 60);
    answer(unlucky, FOUND_OUT, "question-the-chart", 0.9);
    expect(pact(unlucky).active).toBeUndefined();
    expect(labSecrets(unlucky.read())).toEqual([]);
  });

  it("slows nobody down if the pact ended before the answer", () => {
    const tx = pretending(0, 60);
    endPact(tx, "ran-its-course");
    expect(due(tx)).toEqual([INSIDE]);
    answer(tx, PACT_INSIDE, "keep-your-word");
    expect(capability(tx)).toBeCloseTo(1);
  });
});

describe("a discovery the whole world would want", () => {
  const CURE = contentId("base:paper.adaptive-oncogene-silencing-platform");
  const ORDINARY = contentId("base:paper.alexnet");

  function keeping(paperId: typeof CURE, policy = "keep-secret"): Tx {
    return game((draft) => {
      draft.world.paperRace.discoveries[paperId] = {
        paperId,
        discovererLabId: draft.run.playerLabId,
        discoveredAt: tick(START - 20),
        publicationPolicy: policy,
        policyChosenAt: tick(START - 10),
      } as DeepMutable<GameState>["world"]["paperRace"]["discoveries"][string];
    });
  }
  const policy = (state: Readonly<GameState>): string | undefined =>
    state.world.paperRace.discoveries[CURE]?.publicationPolicy;

  it("is a secret while it is in the drawer, and other papers are not", () => {
    expect(
      labSecrets(keeping(CURE).read()).map(({ text, since }) => [text, since]),
    ).toEqual([["the lab has cured cancer and put it in a drawer", START - 10]]);
    expect(labSecrets(keeping(CURE, "publish-openly").read())).toEqual([]);
    expect(labSecrets(keeping(ORDINARY).read())).toEqual([]);
    expect(content.papers.definitions[ORDINARY]).toBeDefined();
  });

  it("belongs to everybody once the lab owns up", () => {
    const state = keeping(CURE).commit({ description: "keep the cure" }).state;
    const [secret] = labSecrets(state);
    const after = applyCommand(state, content, {
      kind: "own-up-to-secret",
      meta: {
        commandId: "test:own-up",
        expectedTick: state.run.tick,
        issuedBy: "player",
      },
      labId: state.run.playerLabId,
      secretId: secret?.id ?? "",
    } as GameCommand).state;
    expect(policy(after)).toBe("publish-openly");
    expect(labSecrets(after)).toEqual([]);
  });

  it("belongs to everybody once it is in the papers, and not when it is hushed up", () => {
    const told = (optionId: string): Tx => {
      const tx = keeping(CURE);
      updateWhistleblowingWeekly(tx, oracle(0));
      answer(tx, INSIDE, optionId);
      return tx;
    };
    expect(policy(told("tell-everybody").read())).toBe("publish-openly");
    const hushed = told("keep-it-quiet");
    expect(policy(hushed.read())).toBe("keep-secret");
    expect(labSecrets(hushed.read())).toHaveLength(1);
  });

  it("names papers that exist", () => {
    const secrets = Object.keys(content.papers.definitions).filter(keepingItIsASecret);
    expect(secrets).toHaveLength(6);
  });
});

describe("owning up", () => {
  it("costs a little Aura, earns a little trust and closes the matter", () => {
    const tx = game();
    hideTheToaster(tx);
    const [secret] = labSecrets(tx.read());
    if (secret === undefined) throw new Error("No secret");
    const before = structuredClone(player(tx));
    const quote = quoteOwnUp(tx.read(), secret.id);
    expect(quote).toEqual({ auraCost: 3, trustChange: 2 });
    expect(ownUpToSecret(tx, secret.id)).toBe(false);
    const after = player(tx);
    expect(after.politics.governmentTrust - before.politics.governmentTrust).toBeCloseTo(
      2,
    );
    expect(before.aura.spendable - after.aura.spendable).toBeCloseTo(3);
    expect(labSecrets(tx.read())).toEqual([]);
    expect(quoteOwnUp(tx.read(), secret.id).blocker).toBeDefined();
  });

  it("says that a lie about the pact ends the pact", () => {
    const tx = game();
    answer(tx, FIRST, "sign-only");
    const [secret] = labSecrets(tx.read());
    if (secret === undefined) throw new Error("No secret");
    expect(ownUpToSecret(tx, secret.id)).toBe(true);
  });

  it("works as a command, and refuses a secret that is already out", () => {
    const tx = game();
    answer(tx, FIRST, "sign-only");
    const signed = tx.commit({ description: "signed in bad faith" }).state;
    const [secret] = labSecrets(signed);
    if (secret === undefined) throw new Error("No secret");
    const command = {
      kind: "own-up-to-secret",
      meta: {
        commandId: "command:own-up",
        expectedTick: signed.run.tick,
        issuedBy: "player",
      },
      labId: signed.run.playerLabId,
      secretId: secret.id,
    } as GameCommand;
    const { state } = applyCommand(signed, content, command);
    expect(state.world.pacingPact?.active).toBeUndefined();
    expect(state.world.pacingPact?.last?.how).toBe("player-left");
    expect(labSecrets(state)).toEqual([]);
    expect(() =>
      applyCommand(state, content, {
        ...command,
        meta: { ...command.meta, commandId: "command:own-up-again" },
      } as GameCommand),
    ).toThrow("isn't hiding this any more");
  });

  it("is too late once somebody else has spoken up", () => {
    const tx = game();
    hideTheToaster(tx);
    goTo(tx, START + SECRET_GRACE_WEEKS);
    updateWhistleblowingWeekly(tx, oracle(0));
    const [secret] = labSecrets(tx.read());
    expect(quoteOwnUp(tx.read(), secret?.id ?? "").blocker).toContain(
      "already spoken up",
    );
  });
});

describe("what the player sees", () => {
  it("never shows which rival is cheating", () => {
    const tx = game();
    answer(tx, FIRST, "agree");
    const view = projectPact(tx.read(), content);
    expect(view).toMatchObject({
      weeksLeft: 26,
      weeksTotal: 26,
      slowdownPercent: 40,
      player: "keeping",
    });
    expect(view?.signatories).toHaveLength(rivals(tx).length);
    expect(JSON.stringify(view)).not.toContain('keeping":');
  });

  it("shows the chance over a year in steps of five", () => {
    const tx = game();
    expect(projectSecrets(tx.read())).toMatchObject({
      items: [],
      yearlyChancePercent: 0,
    });
    hideTheToaster(tx);
    // One small secret: 0.2% a week, which is about a tenth over a year.
    expect(projectSecrets(tx.read()).yearlyChancePercent).toBe(10);
  });

  it("guesses who would hear it from safety culture, never from hidden candour", () => {
    const route = (candour: number, culture: number): string => {
      const tx = game((draft) => {
        setCandour(candour)(draft);
        const lab = draft.labs[draft.run.playerLabId];
        if (lab !== undefined) lab.safety.safetyCulture = rating(culture);
      });
      hideTheToaster(tx);
      return projectSecrets(tx.read()).route;
    };
    expect(route(5, 50)).toBe(route(95, 50));
    expect(route(50, 80)).toBe("inside");
    expect(route(50, 20)).toBe("outside");
  });

  it("survives being saved and loaded", () => {
    const tx = game();
    answer(tx, FIRST, "sign-only");
    goTo(tx, START + SECRET_GRACE_WEEKS);
    updateWhistleblowingWeekly(tx, oracle(0));
    const state = tx.read();
    const loaded = gameStateSchema.parse(JSON.parse(JSON.stringify(state)));
    expect(loaded.world.pacingPact).toEqual(state.world.pacingPact);
    expect(loaded.labs[state.run.playerLabId]?.organisation.whistleblowing).toEqual(
      player(tx).organisation.whistleblowing,
    );
  });
});
