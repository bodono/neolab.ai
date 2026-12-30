import { useEffect, useMemo, useState, type ReactElement } from "react";

import type { GameView } from "@neolab/sim/public";

import { warningStory } from "../models/warning-story.ts";
import { imminentResearcherPromiseWarnings } from "./activity-notice-policy.ts";
import { unansweredDecision } from "./waiting-decisions.ts";

type PresentationItem = GameView["presentationQueue"][number];
type CapabilityPresentationItem = Extract<
  PresentationItem,
  { readonly kind: "capability-tier" }
>;
function sideBatchTitle(items: readonly CapabilityPresentationItem[]): string {
  if (items.length > 1) return `${String(items.length)} rival capability signals`;
  const item = items[0];
  return item === undefined
    ? "Rival capability signal"
    : `${item.modelDisplayName} reportedly reached Tier ${String(item.tierLevel)}`;
}

function weeks(count: number): string {
  return `${String(count)} week${count === 1 ? "" : "s"}`;
}

/** How far the rival is along the same road the player is on. */
function rivalWorksLine(completed: number | undefined): string {
  if (completed === 4) {
    return "That is the last of its four AGI works. The next strong model it trains could start its clock.";
  }
  return completed === undefined || completed < 1
    ? "One of its four AGI works is now complete."
    : `That makes ${["one", "two", "three"][completed - 1] ?? String(completed)} of its four AGI works.`;
}

/** A decision that the player has put off, and that will soon be answered for them. */
export interface ClosingDecisionNotice {
  readonly instanceId: string;
  readonly title: string;
  readonly weeksLeft: number;
  /** What the lab does if nobody answers. */
  readonly otherwise?: string;
}

export function ActivityNoticeLane({
  view,
  closing,
  suppressed,
  onAcknowledgePresentation,
  onInspectAccess,
  onInspectWarnings,
  onInspectRival,
  onInspectResearcher,
  onInspectWorks,
  onPutFirst,
  onReviewDecision,
}: {
  readonly view: GameView;
  readonly closing?: ClosingDecisionNotice | undefined;
  readonly suppressed: boolean;
  readonly onAcknowledgePresentation: (key: string) => void;
  readonly onInspectAccess: () => void;
  readonly onInspectWarnings: () => void;
  readonly onInspectRival: (labId: string) => void;
  readonly onInspectResearcher: (researcherId: string) => void;
  readonly onInspectWorks: () => void;
  readonly onPutFirst: (projectId: string) => void;
  readonly onReviewDecision: (instanceId: string) => void;
}): ReactElement | null {
  const [dismissedAccessKey, setDismissedAccessKey] = useState<string>();
  const [dismissedPromiseKeys, setDismissedPromiseKeys] = useState(
    () => new Set<string>(),
  );
  const [dismissedPactKey, setDismissedPactKey] = useState<string>();
  const [dismissedRivalComponentKeys, setDismissedRivalComponentKeys] = useState(
    () => new Set<string>(),
  );
  // Signals older than this are auto-acknowledged instead of shown: a
  // weeks-old "reportedly reached Tier N" card reads as a stale notification.
  const STALE_SIGNAL_WEEKS = 8;
  const { sideBatch, staleKeys } = useMemo(() => {
    const items = view.presentationQueue
      .filter(
        (item): item is CapabilityPresentationItem =>
          item.kind === "capability-tier" &&
          item.attention === "side" &&
          !item.isPlayerModel,
      )
      .sort((left, right) => left.createdAtTick - right.createdAtTick);
    return {
      // One combined batch rather than a per-tick parade of cards.
      sideBatch: items.filter(
        (item) => view.meta.tick - item.createdAtTick <= STALE_SIGNAL_WEEKS,
      ),
      staleKeys: items
        .filter((item) => view.meta.tick - item.createdAtTick > STALE_SIGNAL_WEEKS)
        .map((item) => item.key),
    };
  }, [view.presentationQueue, view.meta.tick]);
  const staleKeyList = staleKeys.join("|");
  useEffect(() => {
    if (staleKeyList.length === 0) return;
    for (const key of staleKeyList.split("|")) onAcknowledgePresentation(key);
  }, [staleKeyList, onAcknowledgePresentation]);
  const promiseWarnings = useMemo(
    () =>
      imminentResearcherPromiseWarnings(view.people.roster, view.meta.tick).filter(
        (warning) => !dismissedPromiseKeys.has(warning.key),
      ),
    [dismissedPromiseKeys, view.meta.tick, view.people.roster],
  );
  const promiseWarning = promiseWarnings[0];
  const rivalComponentUpdate = useMemo(
    () =>
      [...view.world.componentAnnouncements]
        .reverse()
        .find(
          (announcement) =>
            view.meta.tick - announcement.tick <= STALE_SIGNAL_WEEKS &&
            !dismissedRivalComponentKeys.has(
              `${announcement.labId}:${announcement.componentType}:${announcement.kind}`,
            ),
        ),
    [dismissedRivalComponentKeys, view.meta.tick, view.world.componentAnnouncements],
  );
  const highestTier = sideBatch.reduce(
    (highest, item) => Math.max(highest, item.tierLevel),
    0,
  );
  const sideBatchKey = sideBatch.map((item) => item.key).join("|");

  useEffect(() => {
    if (suppressed) return undefined;
    if (sideBatchKey.length > 0) {
      if (highestTier >= 5) return undefined;
      const timer = window.setTimeout(() => {
        for (const key of sideBatchKey.split("|")) onAcknowledgePresentation(key);
      }, 12_000);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [highestTier, onAcknowledgePresentation, sideBatchKey, suppressed]);

  const accessChange = view.models.autonomy.latestChange;
  const accessKey =
    accessChange?.key === dismissedAccessKey ? undefined : accessChange?.key;
  useEffect(() => {
    if (suppressed || accessKey === undefined) return undefined;
    const timer = window.setTimeout(() => setDismissedAccessKey(accessKey), 12_000);
    return () => window.clearTimeout(timer);
  }, [accessKey, suppressed]);

  const orderNews = view.models.safetyPractice.warningOrderNews;
  const [dismissedOrderNews, setDismissedOrderNews] = useState<string>();
  const orderNewsKey = orderNews?.key === dismissedOrderNews ? undefined : orderNews?.key;
  useEffect(() => {
    if (suppressed || orderNewsKey === undefined) return undefined;
    const timer = window.setTimeout(() => setDismissedOrderNews(orderNewsKey), 12_000);
    return () => window.clearTimeout(timer);
  }, [orderNewsKey, suppressed]);

  const advice = view.facilities.queueAdvice;
  const [dismissedOrderId, setDismissedOrderId] = useState<string>();
  const [seenWorks, setSeenWorks] = useState(() => new Set<string>());
  // The most important order of the game, and nothing else says that it is possible now.
  const readyWork = view.models.candidateProgramme.components.find(
    ({ blockers, componentType, status }) =>
      status === "available" && blockers.length === 0 && !seenWorks.has(componentType),
  );
  const orderId = advice?.projectId === dismissedOrderId ? undefined : advice?.projectId;
  useEffect(() => {
    if (suppressed || orderId === undefined) return undefined;
    const timer = window.setTimeout(() => setDismissedOrderId(orderId), 12_000);
    return () => window.clearTimeout(timer);
  }, [orderId, suppressed]);

  const unanswered = unansweredDecision(view);
  const [dismissedClosing, setDismissedClosing] = useState<string>();
  const [dismissedUnanswered, setDismissedUnanswered] = useState<string>();
  const unansweredKey =
    unanswered === undefined
      ? undefined
      : `${String(unanswered.tick)}:${unanswered.summary}`;

  if (suppressed) return null;
  // The player has just done this, so it goes ahead of older news.
  if (accessChange !== undefined && accessKey !== undefined) {
    return (
      <aside className="activity-notice-lane access-change" aria-live="polite">
        <header>
          <span>ACCESS CHANGED</span>
          <button type="button" onClick={() => setDismissedAccessKey(accessKey)}>
            Dismiss
          </button>
        </header>
        <strong>{accessChange.summary}</strong>
        <button
          className="notice-action"
          type="button"
          onClick={() => {
            setDismissedAccessKey(accessKey);
            onInspectAccess();
          }}
        >
          See or change its access
        </button>
      </aside>
    );
  }
  if (unanswered !== undefined && unansweredKey !== dismissedUnanswered) {
    return (
      <aside className="activity-notice-lane decision-news" aria-live="polite">
        <header>
          <span>DECIDED WITHOUT YOU</span>
          <button type="button" onClick={() => setDismissedUnanswered(unansweredKey)}>
            Dismiss
          </button>
        </header>
        <p>{unanswered.summary}</p>
      </aside>
    );
  }
  if (closing !== undefined && closing.instanceId !== dismissedClosing) {
    return (
      <aside className="activity-notice-lane decision-news" aria-live="polite">
        <header>
          <span>
            {closing.weeksLeft === 0
              ? "LAST CHANCE TO ANSWER"
              : `${weeks(closing.weeksLeft).toUpperCase()} LEFT TO ANSWER`}
          </span>
          <button type="button" onClick={() => setDismissedClosing(closing.instanceId)}>
            Dismiss
          </button>
        </header>
        <strong>{closing.title}</strong>
        {closing.otherwise === undefined ? null : (
          <p>If nobody answers: {closing.otherwise}</p>
        )}
        <button
          className="notice-action"
          type="button"
          onClick={() => onReviewDecision(closing.instanceId)}
        >
          Answer it
        </button>
      </aside>
    );
  }
  if (advice !== undefined && orderId !== undefined) {
    return (
      <aside className="activity-notice-lane queue-advice" aria-live="polite">
        <header>
          <span>IN THE QUEUE</span>
          <button type="button" onClick={() => setDismissedOrderId(orderId)}>
            Dismiss
          </button>
        </header>
        <strong>
          {advice.displayName}{" "}
          {advice.startsInWeeks === undefined
            ? "has to wait"
            : `starts in about ${weeks(advice.startsInWeeks)}`}
        </strong>
        <p>
          {advice.firstStartsInWeeks === 0
            ? "Put first, it starts now."
            : `Put first, it starts in about ${weeks(advice.firstStartsInWeeks)}.`}
          {advice.delayed === undefined
            ? ""
            : ` ${advice.delayed.displayName} then starts ${weeks(advice.delayed.weeks)} later.`}
        </p>
        <button
          className="notice-action"
          type="button"
          onClick={() => {
            setDismissedOrderId(orderId);
            onPutFirst(orderId);
          }}
        >
          Put it first
        </button>
      </aside>
    );
  }
  if (readyWork !== undefined && !view.meta.labBusinessHeld) {
    const seen = (): void =>
      setSeenWorks((current) => new Set([...current, readyWork.componentType]));
    return (
      <aside className="activity-notice-lane queue-advice" aria-live="polite">
        <header>
          <span>ONE OF THE FOUR WORKS</span>
          <button type="button" onClick={seen}>
            Dismiss
          </button>
        </header>
        <strong>{readyWork.displayName} can begin</strong>
        <p>
          Everything it was waiting for is ready. It takes{" "}
          {weeks(readyWork.durationWeeks)}, and an AGI needs all four.
        </p>
        <button
          className="notice-action"
          type="button"
          onClick={() => {
            seen();
            onInspectWorks();
          }}
        >
          See the four works
        </button>
      </aside>
    );
  }
  if (orderNews !== undefined && orderNewsKey !== undefined) {
    // The order answers for the player, who would still like to know what it was about.
    const orderedWarning = view.models.cards
      .filter(({ displayName }) =>
        [",", " "].some((end) => orderNews.text.includes(`about ${displayName}${end}`)),
      )
      .flatMap(({ anomalies }) => anomalies)
      .filter(
        ({ createdAtTick, status, waitsForFunds }) =>
          view.meta.tick - createdAtTick <= 1 &&
          (status === "investigating" || waitsForFunds === true),
      )
      .at(-1);
    return (
      <aside className="activity-notice-lane warning-order-news" aria-live="polite">
        <header>
          <span>ALWAYS INVESTIGATE WARNINGS</span>
          <button type="button" onClick={() => setDismissedOrderNews(orderNewsKey)}>
            Dismiss
          </button>
        </header>
        <strong>{orderNews.text}</strong>
        {orderedWarning === undefined ? null : (
          <p>{warningStory(view, orderedWarning).seen}</p>
        )}
        <button
          className="notice-action"
          type="button"
          onClick={() => {
            setDismissedOrderNews(orderNewsKey);
            onInspectWarnings();
          }}
        >
          See or change the order
        </button>
      </aside>
    );
  }
  if (promiseWarning !== undefined) {
    const weekLabel =
      promiseWarning.weeksRemaining === 1
        ? "1 week"
        : `${String(promiseWarning.weeksRemaining)} weeks`;
    return (
      <aside className="activity-notice-lane promise-warning" aria-live="polite">
        <header>
          <span>
            AGREEMENT ENDING
            {promiseWarnings.length > 1
              ? ` · ${String(promiseWarnings.length)} AT RISK`
              : ""}
          </span>
          <button
            type="button"
            onClick={() =>
              setDismissedPromiseKeys(
                (current) => new Set([...current, promiseWarning.key]),
              )
            }
          >
            Dismiss
          </button>
        </header>
        <strong>
          {promiseWarning.researcherName}'s agreed role is protected for {weekLabel} more
        </strong>
        <p>
          “{promiseWarning.promiseLabel}” is still running. Leave their assignment as it
          is until then and the agreement is kept.
        </p>
        <button
          className="notice-action"
          type="button"
          onClick={() => {
            setDismissedPromiseKeys(
              (current) => new Set([...current, promiseWarning.key]),
            );
            onInspectResearcher(promiseWarning.researcherId);
          }}
        >
          Open researcher dossier
        </button>
      </aside>
    );
  }
  const { pactNews } = view;
  if (pactNews !== undefined && pactNews.key !== dismissedPactKey) {
    return (
      <aside className="activity-notice-lane pact-news" aria-live="polite">
        <header>
          <span>THE PACT IS OVER</span>
          <button type="button" onClick={() => setDismissedPactKey(pactNews.key)}>
            Dismiss
          </button>
        </header>
        <strong>Every lab is back at full speed</strong>
        <p>{pactNews.text}</p>
      </aside>
    );
  }
  if (rivalComponentUpdate !== undefined) {
    const updateKey = `${rivalComponentUpdate.labId}:${rivalComponentUpdate.componentType}:${rivalComponentUpdate.kind}`;
    const dismiss = (): void => {
      setDismissedRivalComponentKeys((current) => new Set([...current, updateKey]));
    };
    return (
      <aside className="activity-notice-lane rival-component-update" aria-live="polite">
        <header>
          <span>RIVAL AGI PROGRAMME</span>
          <button type="button" onClick={dismiss}>
            Dismiss
          </button>
        </header>
        <strong>
          {rivalComponentUpdate.labName}{" "}
          {rivalComponentUpdate.kind === "started" ? "started" : "completed"}{" "}
          {rivalComponentUpdate.componentName}
        </strong>
        <p>
          {rivalComponentUpdate.kind === "started"
            ? "A rival AGI Candidate Programme work is now under construction."
            : rivalWorksLine(
                view.world.rivals.find(
                  ({ labId }) => labId === rivalComponentUpdate.labId,
                )?.candidateWorks.completed,
              )}
        </p>
        <button
          className="notice-action"
          type="button"
          onClick={() => {
            dismiss();
            onInspectRival(rivalComponentUpdate.labId);
          }}
        >
          Open rival intelligence
        </button>
      </aside>
    );
  }
  if (sideBatch.length > 0) {
    const first = sideBatch[0];
    if (first === undefined) return null;
    return (
      <aside
        className={`activity-notice-lane rival-signal tier-${String(highestTier)}`}
        aria-live={highestTier >= 5 ? "assertive" : "polite"}
      >
        <header>
          <span>{highestTier >= 5 ? "FRONTIER WARNING" : "RIVAL UPDATE"}</span>
          <button
            type="button"
            onClick={() => {
              for (const item of sideBatch) onAcknowledgePresentation(item.key);
            }}
          >
            Dismiss
          </button>
        </header>
        <strong>{sideBatchTitle(sideBatch)}</strong>
        {sideBatch.length === 1 ? (
          <p>
            {first.ownerLabName} reports {first.title}. Exact capability and safety remain
            unobservable.
          </p>
        ) : (
          <ul>
            {sideBatch.map((item) => (
              <li key={item.key}>
                {item.ownerLabName}: {item.modelDisplayName}, Tier{" "}
                {String(item.tierLevel)}
              </li>
            ))}
          </ul>
        )}
        <button
          className="notice-action"
          type="button"
          onClick={() => {
            for (const item of sideBatch) onAcknowledgePresentation(item.key);
            onInspectRival(first.ownerLabId);
          }}
        >
          Open rival intelligence
        </button>
      </aside>
    );
  }

  return null;
}
