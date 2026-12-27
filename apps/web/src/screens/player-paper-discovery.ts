import type { ResearchPaperView } from "@neolab/sim/public";

/**
 * Results that wait for the same decision in the same week. Late in the game several
 * land together, and one list is kinder than a parade of full-page windows.
 */
export function papersAwaitingDecision({
  papers,
  pendingPublicationPaperIds,
  acknowledgedPaperIds,
  heldByCrisis,
}: {
  readonly papers: readonly ResearchPaperView[];
  readonly pendingPublicationPaperIds: readonly string[];
  readonly acknowledgedPaperIds: ReadonlySet<string>;
  readonly heldByCrisis: boolean;
}): readonly ResearchPaperView[] {
  if (heldByCrisis) return [];
  const pending = new Set(pendingPublicationPaperIds);
  return papers.filter(
    (paper) =>
      paper.playerHasDiscovered &&
      paper.worldFirst &&
      pending.has(paper.paperId) &&
      !acknowledgedPaperIds.has(paper.paperId),
  );
}

export function selectUnacknowledgedPlayerPaper({
  papers,
  pendingPublicationPaperIds,
  acknowledgedPaperIds,
  currentTick,
  heldByCrisis,
  paperDiscoveryPauseActive,
}: {
  readonly papers: readonly ResearchPaperView[];
  readonly pendingPublicationPaperIds: readonly string[];
  readonly acknowledgedPaperIds: ReadonlySet<string>;
  readonly currentTick: number;
  /** Publication choices wait on the Research page until the crisis is over. */
  readonly heldByCrisis: boolean;
  readonly paperDiscoveryPauseActive: boolean;
}): ResearchPaperView | undefined {
  if (heldByCrisis) return undefined;
  const pendingPublication = new Set(pendingPublicationPaperIds);
  return [...papers]
    .filter((paper) => {
      if (!paper.playerHasDiscovered || acknowledgedPaperIds.has(paper.paperId)) {
        return false;
      }
      // Independent rediscoveries are concise side notifications. Only a
      // world-first result can open the blocking publication dossier.
      if (!paper.worldFirst) return false;
      if (pendingPublication.has(paper.paperId)) return true;
      const playerReachedAt =
        paper.playerDiscoveredAtTick ??
        (paper.worldFirst ? paper.discoveredAtTick : undefined);
      return (
        paperDiscoveryPauseActive &&
        playerReachedAt !== undefined &&
        currentTick - playerReachedAt >= 0 &&
        currentTick - playerReachedAt <= 1
      );
    })
    .sort(
      (left, right) =>
        (right.playerDiscoveredAtTick ?? right.discoveredAtTick) -
        (left.playerDiscoveredAtTick ?? left.discoveredAtTick),
    )[0];
}
