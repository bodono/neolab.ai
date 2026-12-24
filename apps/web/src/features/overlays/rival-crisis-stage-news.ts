import type { GameView } from "../../runtime/index.ts";

type Announcement = GameView["world"]["crisisStageAnnouncements"][number];

export function rivalCrisisStageKey(announcement: Announcement): string {
  return `${announcement.labId}:${announcement.modelId}:${announcement.kind}:${announcement.stage}:${String(announcement.tick)}`;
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
