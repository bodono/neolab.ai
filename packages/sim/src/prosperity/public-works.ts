import { applyEffect } from "../engine/effect-executor.ts";
import type { SimulationTransaction } from "../engine/transaction.ts";
import type { GameState, LabState, ProsperityProgrammeId } from "../model/state.ts";

/**
 * What a rich lab can do with its money besides building more computers: pay for
 * the public side of a Prosperity Programme. Each programme has three steps, one
 * after the other. A finished step adds readiness, which decides how much good an
 * AGI does once it is deployed. It never makes the AGI itself come sooner or safer.
 */
export interface PublicWorksStep {
  readonly step: 1 | 2 | 3;
  readonly name: string;
  readonly line: string;
  readonly costMillions: number;
  readonly readiness: number;
}

export const PUBLIC_WORKS_WEEKS = 26;

const STEP_TERMS = [
  { step: 1, costMillions: 25_000, readiness: 4 },
  { step: 2, costMillions: 100_000, readiness: 5 },
  { step: 3, costMillions: 400_000, readiness: 6 },
] as const;

const STEP_COPY: Readonly<
  Record<ProsperityProgrammeId, readonly (readonly [name: string, line: string])[]>
> = {
  "medicine-biological-discovery": [
    [
      "Pilot clinics",
      "Twelve clinics try the first AI-designed treatments. The waiting rooms get newer magazines.",
    ],
    [
      "A national service",
      "Every hospital in one country joins in. The paperwork makes a full recovery too.",
    ],
    [
      "Clinics worldwide",
      "Every clinic on Earth gets the tools, even the one up the mountain with the goat.",
    ],
  ],
  "clean-energy-climate-repair": [
    ["A pilot plant", "One plant, one small town and a whole year without a power cut."],
    [
      "A national grid",
      "A whole country runs on it. The old power station becomes a climbing wall.",
    ],
    [
      "A worldwide grid",
      "Cheap, clean power everywhere. The sky is asked for a comment and is blue.",
    ],
  ],
  "materials-manufacturing-abundance": [
    [
      "A pilot factory",
      "One factory makes better concrete. The concrete people are thrilled.",
    ],
    ["A national supply", "Houses get cheaper to build, and they still stay up."],
    [
      "A worldwide supply",
      "Good materials at cost, for anybody who wants to build something.",
    ],
  ],
  "public-knowledge-institutions": [
    ["Pilot schools", "Forty schools get a patient tutor that never sighs."],
    [
      "Schools nationwide",
      "Every pupil in one country gets the tutor. Homework excuses get much better.",
    ],
    [
      "Schools worldwide",
      "A good teacher for every child on Earth, in every language, including teenager.",
    ],
  ],
};

export function publicWorksSteps(
  programmeId: ProsperityProgrammeId,
): readonly PublicWorksStep[] {
  return STEP_TERMS.map((terms, index) => {
    const [name, line] = STEP_COPY[programmeId][index] ?? [];
    if (name === undefined || line === undefined) {
      throw new Error(
        `No public works copy for ${programmeId} step ${String(index + 1)}`,
      );
    }
    return { ...terms, name, line };
  });
}

function startedFlag(programmeId: ProsperityProgrammeId, step: number): string {
  return `public-works:${programmeId}:${String(step)}`;
}

function startedAt(
  lab: Readonly<LabState>,
  programmeId: ProsperityProgrammeId,
  step: number,
): number | undefined {
  const value = lab.flags[startedFlag(programmeId, step)];
  return typeof value === "number" ? value : undefined;
}

export type PublicWorksStepStatus = "done" | "running" | "next" | "later";

export interface PublicWorksStepState extends PublicWorksStep {
  readonly status: PublicWorksStepStatus;
  /** Weeks until a running step is finished. */
  readonly weeksLeft?: number;
  /** Readiness that the next step would add if programmes went above 100. */
  readonly readinessWasted?: number;
}

export function publicWorksProgress(
  state: Readonly<GameState>,
  programmeId: ProsperityProgrammeId,
): readonly PublicWorksStepState[] {
  const lab = state.labs[state.run.playerLabId];
  let nextGiven = false;
  return publicWorksSteps(programmeId).map((step) => {
    const start = lab === undefined ? undefined : startedAt(lab, programmeId, step.step);
    if (start !== undefined) {
      const weeksLeft = start + PUBLIC_WORKS_WEEKS - state.run.tick;
      if (weeksLeft <= 0) return { ...step, status: "done" };
      nextGiven = true;
      return { ...step, status: "running", weeksLeft };
    }
    if (nextGiven) return { ...step, status: "later" };
    nextGiven = true;
    return { ...step, status: "next" };
  });
}

/** The readiness that finished public works add to a programme. */
export function publicWorksReadiness(
  state: Readonly<GameState>,
  programmeId: ProsperityProgrammeId,
): number {
  return publicWorksProgress(state, programmeId).reduce(
    (sum, step) => sum + (step.status === "done" ? step.readiness : 0),
    0,
  );
}

/** Not worth the player's attention before the lab could pay for a first step. */
export function publicWorksOpen(state: Readonly<GameState>): boolean {
  const lab = state.labs[state.run.playerLabId];
  if (lab === undefined || state.run.phase === "foundation") return false;
  return (
    lab.finance.cash >= STEP_TERMS[0].costMillions ||
    Object.keys(lab.flags).some((flag) => flag.startsWith("public-works:"))
  );
}

export interface PublicWorksQuote {
  readonly step?: PublicWorksStep;
  readonly blocker?: string;
}

/** How much of a step still fits below 100, in the whole numbers that the player sees. */
export function readinessThatFits(step: PublicWorksStep, readiness: number): number {
  return Math.min(step.readiness, Math.max(0, 100 - Math.round(readiness)));
}

/** The step that money would buy now, and what stands in its way. */
export function quotePublicWorks(
  state: Readonly<GameState>,
  programmeId: ProsperityProgrammeId,
  readiness = 0,
): PublicWorksQuote {
  const lab = state.labs[state.run.playerLabId];
  if (lab === undefined) return { blocker: "There is no lab to pay for this" };
  const progress = publicWorksProgress(state, programmeId);
  const running = progress.find((step) => step.status === "running");
  if (running !== undefined) return { blocker: "The step before it is still running" };
  const step = progress.find((candidate) => candidate.status === "next");
  if (step === undefined) return { blocker: "All three steps are paid for" };
  if (state.run.phase === "foundation") {
    return { step, blocker: "The world is not ready for this yet" };
  }
  if (state.endgame.stage === "rollout" || state.endgame.stage === "resolved") {
    return { step, blocker: "Your AGI is already being deployed" };
  }
  if (readinessThatFits(step, readiness) === 0) {
    return { step, blocker: "This programme is as ready as it can be" };
  }
  if (lab.finance.cash < step.costMillions) {
    return { step, blocker: "Not enough cash" };
  }
  return { step };
}

export function startPublicWorks(
  tx: SimulationTransaction,
  programmeId: ProsperityProgrammeId,
): void {
  const { step, blocker } = quotePublicWorks(tx.read(), programmeId);
  if (step === undefined || blocker !== undefined) {
    throw new Error(blocker ?? "No public works step is left");
  }
  const flag = startedFlag(programmeId, step.step);
  applyEffect(
    tx,
    {
      kind: "add-resource",
      subject: { type: "player-lab" },
      resource: "cash",
      amount: 0 - step.costMillions,
      financeCategory: "project-cost",
    },
    { kind: "system", id: flag },
  );
  tx.update((draft) => {
    const lab = draft.labs[draft.run.playerLabId];
    if (lab === undefined) throw new Error("Public works need a player lab");
    lab.flags[flag] = draft.run.tick;
  });
}
