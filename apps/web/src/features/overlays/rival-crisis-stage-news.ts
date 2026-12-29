import type { GameView } from "../../runtime/index.ts";

type Announcement = GameView["world"]["crisisStageAnnouncements"][number];

/**
 * Only the start and the end of a rival's crisis open a window. The stages between
 * them move the race bar, and stopping for each one would stop the race itself.
 */
export function rivalStageOpensWindow(
  announcement: Announcement,
): announcement is Announcement & { readonly kind: "entered" | "completed" } {
  return announcement.kind !== "advanced";
}

/** One launch warning per rival candidate, until its launch moves away and comes back. */
export function rivalDeploymentWarningKey(
  rival: GameView["world"]["rivals"][number],
): string {
  const countdown = rival.candidateCountdown;
  return `${rival.labId}:${countdown?.modelName ?? "none"}:${String(countdown?.finalDeploymentWarningAtTick ?? 0)}`;
}

export function rivalCrisisStageKey(announcement: Announcement): string {
  return `${announcement.labId}:${announcement.modelId}:${announcement.kind}:${announcement.stage}:${String(announcement.tick)}`;
}

/** How much news of this kind came before, including from two labs in one week. */
export function earlierRivalCrisisNews(
  announcements: readonly Announcement[],
  news: Announcement,
): number {
  const newsKey = rivalCrisisStageKey(news);
  const alike = announcements.filter(({ kind }) => kind === news.kind);
  return Math.max(
    0,
    alike.findIndex((announcement) => rivalCrisisStageKey(announcement) === newsKey),
  );
}

/**
 * Rival news a loaded game has already shown. Closing a window is not saved, so
 * without this the last few weeks of news would open again as if it were new. The
 * pause an announcement asks for is saved, so while it stands the news from the
 * week that just ended is still owed.
 */
export function rivalCrisisStagesSeenAtLoad(view: GameView | undefined): Set<string> {
  if (view === undefined) return new Set();
  const pending = view.eventQueue.autoPauseReasons.includes("rival-crisis-stage");
  return new Set(
    view.world.crisisStageAnnouncements
      .filter((announcement) => !pending || announcement.tick < view.meta.tick - 1)
      .map(rivalCrisisStageKey),
  );
}
