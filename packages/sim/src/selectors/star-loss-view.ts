import type { CompiledContent, ContentId } from "@neolab/content-schema";

import type { LabId, ResearcherId } from "../model/ids.ts";
import type { GameState } from "../model/state.ts";
import {
  HANDOVER_TAG,
  handoverGap,
  POACHED_STAR_PACE,
  POACHED_STAR_WEEKS,
  POACHED_STARS_COUNTED,
  poachedStars,
} from "../researchers/leaving.ts";

/** What it costs the lab when a star goes. Nothing is listed that would not happen. */
export interface StarLossView {
  readonly handover?: {
    readonly programmeName: string;
    readonly slowerPercent: number;
    readonly weeks: number;
  };
  readonly rival?: {
    readonly labName: string;
    readonly fasterPercent: number;
    readonly weeks: number;
  };
}

function programmeName(content: CompiledContent, programmeId: ContentId): string {
  return (
    content.research.capabilityDomains[programmeId]?.name ??
    content.research.safetyPrograms[programmeId]?.name ??
    "Their programme"
  );
}

function rivalGain(
  state: Readonly<GameState>,
  content: CompiledContent,
  rivalLabId: LabId | undefined,
  weeks: number,
): Pick<StarLossView, "rival"> {
  const lab = rivalLabId === undefined ? undefined : state.labs[rivalLabId];
  if (lab === undefined || state.world.rivals[lab.id] === undefined || weeks <= 0) {
    return {};
  }
  return {
    rival: {
      labName: content.labs[lab.definitionId]?.displayName ?? "A rival lab",
      fasterPercent: Math.round(POACHED_STAR_PACE * 100),
      weeks,
    },
  };
}

/** Before they go: what their leaving, or their leaving for this rival, would do. */
export function projectStarLoss(
  state: Readonly<GameState>,
  content: CompiledContent,
  researcherId: ResearcherId,
  rivalLabId?: LabId,
): StarLossView {
  const researcher = state.researchers[researcherId];
  const gap = researcher === undefined ? undefined : handoverGap(state, researcher);
  const oneMoreCounts =
    rivalLabId !== undefined &&
    poachedStars(state, rivalLabId).length < POACHED_STARS_COUNTED;
  return {
    ...(gap === undefined
      ? {}
      : {
          handover: {
            programmeName: programmeName(content, gap.programmeId),
            slowerPercent: Math.round(gap.slowdown * 100),
            weeks: gap.weeks,
          },
        }),
    ...(oneMoreCounts ? rivalGain(state, content, rivalLabId, POACHED_STAR_WEEKS) : {}),
  };
}

/** After they went: what is slower and faster now. */
export function selectStarLoss(
  state: Readonly<GameState>,
  content: CompiledContent,
  researcherId: ResearcherId,
  rivalLabId?: LabId,
): StarLossView {
  const gap = Object.values(state.modifiers).find(
    (modifier) =>
      modifier.tags.includes(HANDOVER_TAG) &&
      modifier.source.id === researcherId &&
      (modifier.endsAt ?? 0) > state.run.tick,
  );
  const programmeId = gap?.target
    .replace(/^lab\.research\.program\./, "")
    .replace(/\.output$/, "");
  const star =
    rivalLabId === undefined
      ? undefined
      : poachedStars(state, rivalLabId).find(
          (candidate) => candidate.researcherId === researcherId,
        );
  return {
    ...(gap?.endsAt === undefined || programmeId === undefined
      ? {}
      : {
          handover: {
            programmeName: programmeName(content, programmeId as ContentId),
            slowerPercent: Math.round((1 - gap.value) * 100),
            weeks: gap.endsAt - state.run.tick,
          },
        }),
    ...rivalGain(state, content, rivalLabId, star?.weeksLeft ?? 0),
  };
}
