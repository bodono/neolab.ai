import type { GameView } from "@neolab/sim/public";

type Star = GameView["people"]["roster"][number];
type LeadsView = Pick<GameView, "people" | "research">;

const LAST_LEVEL = 100;

function fields(view: LeadsView): readonly {
  readonly programId: string;
  readonly name: string;
  readonly level: number;
}[] {
  return [...view.research.capabilityDomains, ...view.research.safetyPrograms];
}

/** A field at its last level has nothing left for a lead to speed up. */
export function fieldIsFinished(view: LeadsView, programId: string | undefined): boolean {
  return fields(view).some(
    (field) => field.programId === programId && field.level >= LAST_LEVEL,
  );
}

const bonusIn = (star: Star, programId: string): number =>
  star.researchSkills.find(({ programmeId }) => programmeId === programId)
    ?.leadOutputBonusPercent ?? 0;

export interface LeadMove {
  readonly star: Star;
  /** The finished field that the star leads now. */
  readonly from: string;
  readonly to: string;
  readonly bonusPercent: number;
  /** Whoever leads the new field now, and adds less there. */
  readonly present?: { readonly name: string; readonly bonusPercent: number };
}

/** Anything smaller isn't worth the player's time. */
const WORTH_A_MOVE_PERCENT = 5;

/** The star in a finished field who would add the most in one that isn't. */
export function bestLeadMove(view: LeadsView): LeadMove | undefined {
  const stars = view.people.roster.filter(({ status }) => status === "employed");
  const open = fields(view).filter(({ level }) => level < LAST_LEVEL);
  let best: { readonly move: LeadMove; readonly gain: number } | undefined;
  for (const star of stars) {
    const from = fields(view).find(
      ({ programId, level }) =>
        programId === star.assignment?.targetId && level >= LAST_LEVEL,
    );
    if (from === undefined) continue;
    for (const field of open) {
      const lead = stars.find(
        ({ assignment }) => assignment?.targetId === field.programId,
      );
      const bonusPercent = bonusIn(star, field.programId);
      const present =
        lead === undefined
          ? undefined
          : { name: lead.displayName, bonusPercent: bonusIn(lead, field.programId) };
      const gain = bonusPercent - (present?.bonusPercent ?? 0);
      if (gain < WORTH_A_MOVE_PERCENT || gain <= (best?.gain ?? 0)) continue;
      best = {
        gain,
        move: {
          star,
          from: from.name,
          to: field.name,
          bonusPercent,
          ...(present === undefined ? {} : { present }),
        },
      };
    }
  }
  return best?.move;
}
