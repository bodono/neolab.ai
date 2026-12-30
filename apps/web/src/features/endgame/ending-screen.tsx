import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactElement,
} from "react";
import {
  formatGameWeek,
  formatGameWeekInText,
  reportLabel,
  reportWords,
  SAFEST_ENDING_MAX_DECEPTIVE_INTENT,
} from "@neolab/sim/public";

import type { HighScoreBoard, HighScoreEntry } from "@neolab/sim/public";
import type { BrowserPostRunAudit, GameView } from "../../runtime/index.ts";
import { FEEDBACK_URL } from "../../runtime/local-diagnostics.ts";
import { AudioControl } from "../../audio/audio-control.tsx";
import { HighScoreBoards } from "../../screens/high-scores-screen.tsx";
import { CreditsRoll } from "./credits-roll.tsx";
import { safeEndingAftermathTimeline } from "./ending-aftermath.ts";

const VICTORY_FIREWORKS = [
  { x: "7%", y: "11%", delay: "0s", colour: "#f6cf72" },
  { x: "24%", y: "7%", delay: "1.4s", colour: "#8be2c1" },
  { x: "43%", y: "17%", delay: "3.1s", colour: "#63b9ff" },
  { x: "63%", y: "9%", delay: "0.6s", colour: "#ff8cc6" },
  { x: "84%", y: "15%", delay: "2.2s", colour: "#ff9b6b" },
  { x: "96%", y: "5%", delay: "4.5s", colour: "#caa8ff" },
  { x: "15%", y: "34%", delay: "3.8s", colour: "#ff8cc6" },
  { x: "34%", y: "43%", delay: "0.9s", colour: "#ff9b6b" },
  { x: "55%", y: "35%", delay: "2.7s", colour: "#f6cf72" },
  { x: "75%", y: "47%", delay: "4.9s", colour: "#8be2c1" },
  { x: "92%", y: "38%", delay: "1.8s", colour: "#63b9ff" },
  { x: "5%", y: "62%", delay: "5.2s", colour: "#63b9ff" },
  { x: "25%", y: "71%", delay: "2.4s", colour: "#caa8ff" },
  { x: "46%", y: "58%", delay: "4.1s", colour: "#8be2c1" },
  { x: "67%", y: "69%", delay: "1.1s", colour: "#f6cf72" },
  { x: "87%", y: "63%", delay: "3.5s", colour: "#ff8cc6" },
  { x: "13%", y: "89%", delay: "2.9s", colour: "#ff9b6b" },
  { x: "38%", y: "84%", delay: "5.5s", colour: "#f6cf72" },
  { x: "61%", y: "91%", delay: "1.9s", colour: "#63b9ff" },
  { x: "82%", y: "86%", delay: "4.4s", colour: "#caa8ff" },
] as const;

function VictoryFireworks(): ReactElement {
  return (
    <div className="victory-fireworks" aria-hidden="true">
      {VICTORY_FIREWORKS.map((firework) => (
        <span
          className="victory-firework"
          key={`${firework.x}:${firework.y}`}
          style={
            {
              "--firework-x": firework.x,
              "--firework-y": firework.y,
              "--firework-delay": firework.delay,
              "--firework-colour": firework.colour,
            } as CSSProperties
          }
        >
          {Array.from({ length: 16 }, (_, index) => (
            <i
              key={index}
              style={
                {
                  "--firework-angle": `${String(index * 22.5)}deg`,
                  "--firework-distance": `${String(72 + (index % 4) * 18)}px`,
                } as CSSProperties
              }
            />
          ))}
        </span>
      ))}
    </div>
  );
}

function signed(value: number): string {
  return `${value > 0 ? "+" : ""}${value.toFixed(1)}`;
}

function endingVerdict(
  status: GameView["meta"]["status"],
  endingClass: BrowserPostRunAudit["ending"]["endingClass"],
  consequence: BrowserPostRunAudit["ending"]["consequence"],
): string {
  if (status === "won") return "GAME COMPLETE · VICTORY";
  if (consequence === "extinction") return "GAME OVER · HUMAN EXTINCTION";
  if (consequence === "catastrophic-control-loss") {
    return "GAME OVER · CATASTROPHIC LOSS";
  }
  if (consequence === "contained-control-loss") {
    return "GAME OVER · CATASTROPHE AVERTED";
  }
  if (endingClass === "survival") return "GAME OVER · HUMANITY SURVIVES";
  return "GAME OVER · LOSS";
}

function humanOutcome(
  consequence: BrowserPostRunAudit["ending"]["consequence"],
): string | undefined {
  if (consequence === "extinction") {
    return "HUMAN OUTCOME · EXTINCTION · NO SURVIVORS";
  }
  if (consequence === "catastrophic-control-loss") {
    return "HUMAN OUTCOME · HUMANITY SURVIVES · RELIABLE HUMAN CONTROL DOES NOT";
  }
  if (consequence === "contained-control-loss") {
    return "HUMAN OUTCOME · HUMANITY SURVIVES · CONTAINMENT RESTORED";
  }
  return undefined;
}

function humanOutcomeStatement(
  consequence: BrowserPostRunAudit["ending"]["consequence"],
): string | undefined {
  if (consequence === "extinction") {
    return "Humanity is extinct. No humans survive this ending.";
  }
  if (consequence === "catastrophic-control-loss") {
    return "Humanity survives this ending, but the catastrophe permanently ends reliable human control.";
  }
  if (consequence === "contained-control-loss") {
    return "Humanity survives and human control is restored, but the programme is destroyed.";
  }
  return undefined;
}

export function EndingScreen({
  view,
  audit,
  onRestart,
  onHighScores,
  highScoreBoards,
  highScoreBusy,
  highScoreError,
  onDeleteHighScore,
}: {
  readonly view: GameView;
  readonly audit: BrowserPostRunAudit;
  readonly onRestart: (withoutSaving?: boolean) => Promise<string | undefined>;
  readonly onHighScores: () => void;
  readonly highScoreBoards: Readonly<Record<HighScoreBoard, readonly HighScoreEntry[]>>;
  readonly highScoreBusy: boolean;
  readonly highScoreError: string | undefined;
  readonly onDeleteHighScore: (runId: string) => void;
}): ReactElement {
  const isVictory = view.meta.status === "won";
  const [section, setSection] = useState<"summary" | "audit" | "high-scores">("summary");
  const [restartArmed, setRestartArmed] = useState(false);
  const screenRef = useRef<HTMLElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const [reduceMotion] = useState(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const [credits, setCredits] = useState<"closed" | "replay">("closed");
  const outcome = humanOutcome(audit.ending.consequence);
  const outcomeStatement = humanOutcomeStatement(audit.ending.consequence);
  const aftermathTimeline = safeEndingAftermathTimeline(audit.ending.aftermathTimeline);

  useEffect(() => {
    // The game page may have been left scrolled down, and the verdict is at the top.
    window.scrollTo({ top: 0, left: 0 });
    screenRef.current?.focus({ preventScroll: true });
  }, []);

  function showSection(nextSection: "summary" | "audit" | "high-scores"): void {
    setCredits("closed");
    setSection(nextSection);
    setRestartArmed(false);
    if (nextSection === "high-scores") onHighScores();
    window.requestAnimationFrame(() => {
      contentRef.current?.scrollIntoView({ block: "start" });
    });
  }

  return (
    <main
      ref={screenRef}
      className={`ending-screen ending-${audit.ending.endingClass} ending-${audit.ending.consequence}`}
      aria-labelledby="ending-title"
      tabIndex={-1}
      data-testid={
        audit.ending.id.endsWith("the-worlds-most-expensive-insolvency")
          ? "insolvency-ending"
          : "ending-screen"
      }
    >
      {isVictory ? <VictoryFireworks /> : null}
      <div className="ending-audio-control">
        <AudioControl />
      </div>
      {credits === "closed" ? null : (
        <CreditsRoll reduceMotion={reduceMotion} onDone={() => setCredits("closed")} />
      )}
      <nav className="ending-navigation" aria-label="End-of-run views">
        <div className="ending-navigation-views">
          <button
            className={section === "summary" && credits === "closed" ? "active" : ""}
            type="button"
            onClick={() => showSection("summary")}
            aria-pressed={section === "summary" && credits === "closed"}
          >
            Run summary
          </button>
          <button
            className={section === "audit" && credits === "closed" ? "active" : ""}
            type="button"
            onClick={() => showSection("audit")}
            aria-pressed={section === "audit" && credits === "closed"}
          >
            What Actually Happened
          </button>
          <button
            className={section === "high-scores" && credits === "closed" ? "active" : ""}
            type="button"
            onClick={() => showSection("high-scores")}
            aria-pressed={section === "high-scores" && credits === "closed"}
          >
            Local high scores
          </button>
          <button
            className={credits === "replay" ? "active" : ""}
            type="button"
            onClick={() => {
              setRestartArmed(false);
              setCredits("replay");
            }}
            aria-pressed={credits === "replay"}
          >
            Roll credits
          </button>
          <a
            className="feedback-link"
            href={FEEDBACK_URL}
            target="_blank"
            rel="noreferrer"
          >
            Send feedback ↗
          </a>
        </div>
        <EndingReturnControls
          armed={restartArmed}
          onArm={() => setRestartArmed(true)}
          onCancel={() => setRestartArmed(false)}
          onRestart={onRestart}
        />
      </nav>
      <section className="ending-hero">
        <p className="ending-verdict">
          {endingVerdict(
            view.meta.status,
            audit.ending.endingClass,
            audit.ending.consequence,
          )}
        </p>
        <h1 id="ending-title">{audit.ending.displayName}</h1>
        <p className="ending-finality">
          The clock has stopped. This run is over; the record below explains what happened
          and why.
        </p>
        {outcome === undefined ? null : <p className="ending-human-outcome">{outcome}</p>}
        <section className="ending-outcome" aria-labelledby="ending-outcome-title">
          <h2 id="ending-outcome-title">What happened</h2>
          {outcomeStatement === undefined ? null : (
            <p className="ending-outcome-human">{outcomeStatement}</p>
          )}
          <p className="ending-outcome-cause">{audit.ending.mechanicalCause}</p>
        </section>
        <div className="ending-aftermath">
          <p className="eyebrow">AFTERMATH // THE WORLD AFTER THIS RUN</p>
          <h2>What became of the future</h2>
          <p className="ending-epilogue">{audit.ending.epilogue}</p>
          {aftermathTimeline.length === 0 ? null : (
            <ol className="ending-aftermath-timeline">
              {aftermathTimeline.map((beat) => (
                <li key={`${beat.horizon}:${beat.title}`}>
                  <p>{beat.horizon}</p>
                  <h3>{beat.title}</h3>
                  <p>{beat.text}</p>
                </li>
              ))}
            </ol>
          )}
        </div>
      </section>

      <div ref={contentRef} className="ending-view">
        {section === "summary" ? (
          <>
            <FinalScore view={view} />
            <section className="ending-causes" aria-labelledby="ending-causes-title">
              <p className="eyebrow">CAUSES</p>
              <h2 id="ending-causes-title">Why this run ended here</h2>
              <p>
                What failed, if anything, what you could have known, what came down to
                chance, and what else you could have done.
              </p>
              <div>
                <CauseList
                  title="What went wrong"
                  items={audit.mechanicalCauses.weakestGates}
                  empty={
                    audit.earlierAttempts.length === 0
                      ? "Nothing in a launch had failed before this ending."
                      : "Nothing failed this last time. The earlier attempts are under What Actually Happened."
                  }
                />
                <CauseList
                  title="Evidence available beforehand"
                  items={audit.mechanicalCauses.evidenceAvailableBeforeFailure}
                  empty="The run ended before a final review."
                />
                <CauseList
                  title="What came down to chance"
                  items={audit.mechanicalCauses.irreducibleUncertainty}
                  empty="Nothing. No roll of the dice decided this ending."
                />
                <CauseList
                  title="What else you could have done"
                  items={audit.mechanicalCauses.strategicAlternatives}
                  empty="No clear alternative stands out for this ending."
                />
              </div>
            </section>
          </>
        ) : section === "audit" ? (
          <PostRunAudit audit={audit} />
        ) : (
          <section
            className="ending-high-scores"
            aria-labelledby="ending-high-scores-title"
          >
            <header>
              <p className="eyebrow">LOCAL RECORDS // NO NETWORK SUBMISSION</p>
              <h2 id="ending-high-scores-title">High scores</h2>
              <p>
                These records live only in this browser. This finished run stays open
                while you look around.
              </p>
            </header>
            <HighScoreBoards
              boards={highScoreBoards}
              busy={highScoreBusy}
              error={highScoreError}
              onDelete={onDeleteHighScore}
            />
          </section>
        )}
      </div>
      <p className="ending-independence-notice">
        Neolab.ai is independent fiction and satire. It is not affiliated with or endorsed
        by Google, Google DeepMind, or any person or organisation depicted or parodied.{" "}
        <a
          href={`${import.meta.env.BASE_URL}DISCLAIMER.md`}
          target="_blank"
          rel="noreferrer"
        >
          Full notice ↗
        </a>
        {" · "}
        <a href={`${import.meta.env.BASE_URL}LICENSE`} target="_blank" rel="noreferrer">
          Proprietary licence ↗
        </a>
        {" · "}
        <a
          href={`${import.meta.env.BASE_URL}THIRD_PARTY_NOTICES.md`}
          target="_blank"
          rel="noreferrer"
        >
          Third-party notices ↗
        </a>
      </p>
    </main>
  );
}

export function EndingReturnControls({
  armed,
  onArm,
  onCancel,
  onRestart,
}: {
  readonly armed: boolean;
  readonly onArm: () => void;
  readonly onCancel: () => void;
  readonly onRestart: (withoutSaving?: boolean) => Promise<string | undefined>;
}): ReactElement {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function returnToTitle(withoutSaving = false): Promise<void> {
    setBusy(true);
    setError(undefined);
    const restartError = await onRestart(withoutSaving);
    if (restartError !== undefined) {
      setError(restartError);
      setBusy(false);
    }
  }

  return (
    <div className={`ending-return ${armed ? "armed" : ""}`}>
      {armed ? (
        <>
          <span id="ending-return-warning">
            This closes the finished run and returns to the title screen. You cannot come
            back.
          </span>
          {error === undefined ? null : (
            <span className="ending-return-error" role="alert">
              The finished run could not be saved: {error}
            </span>
          )}
          <button
            className="ending-return-confirm"
            type="button"
            disabled={busy}
            aria-describedby="ending-return-warning"
            onClick={() => void returnToTitle()}
          >
            {busy ? "Saving…" : "Yes, return to title"}
          </button>
          <button
            className="ending-return-cancel"
            type="button"
            disabled={busy}
            onClick={() => {
              setError(undefined);
              onCancel();
            }}
          >
            Stay here
          </button>
          {error === undefined ? null : (
            <button
              className="ending-return-cancel"
              type="button"
              onClick={() => void returnToTitle(true)}
            >
              Leave without saving
            </button>
          )}
        </>
      ) : (
        <button
          className="ending-return-button"
          type="button"
          onClick={() => {
            setError(undefined);
            onArm();
          }}
        >
          Return to title
        </button>
      )}
    </div>
  );
}

function FinalScore({ view }: { readonly view: GameView }): ReactElement {
  const final = view.score.final;
  if (final === undefined) {
    return (
      <section className="ending-score" aria-labelledby="ending-score-title">
        <h2 id="ending-score-title">Score unavailable</h2>
        <p>This game ended before the game kept final scores.</p>
      </section>
    );
  }
  return (
    <section className="ending-score" aria-labelledby="ending-score-title">
      <header>
        <div>
          <p className="eyebrow">FINAL SCORE</p>
          <h2 id="ending-score-title">
            {final.adjustedScore.toLocaleString("en-GB")} points
          </h2>
          <p className="ending-peak-valuation">
            At its peak the market valued the lab at{" "}
            {view.finance.valuation.peakMarkLabel}.
          </p>
        </div>
        <dl className="score-final-maths">
          <div>
            <dt>Raw score</dt>
            <dd>{final.rawScore.toLocaleString("en-GB")}</dd>
          </div>
          {final.rawScore < 0 ? null : (
            <>
              <div>
                <dt>Difficulty</dt>
                <dd>×{final.difficultyMultiplier.toFixed(2)}</dd>
              </div>
              <div>
                <dt>How it ended</dt>
                <dd>×{final.victoryClassMultiplier.toFixed(2)}</dd>
              </div>
            </>
          )}
        </dl>
      </header>
      {view.score.endingVerdict === undefined ? null : (
        <p className="score-ending-verdict">{view.score.endingVerdict}</p>
      )}
      <div className="ending-score-categories">
        {view.score.categories.map((category) => (
          <article
            key={category.id}
            style={{ "--score-colour": category.colour } as CSSProperties}
          >
            <header>
              <h3>{category.name}</h3>
              <strong>
                {category.total > 0 ? "+" : ""}
                {category.total.toLocaleString("en-GB")}
              </strong>
            </header>
            {category.entries.length === 0 ? (
              <p>No awards or penalties recorded.</p>
            ) : (
              <ScoreEntries entries={category.entries} />
            )}
          </article>
        ))}
      </div>
      <p className="ending-score-eligibility">
        {final.leaderboardEligibility === "winning-run"
          ? "Saved to both score boards on this computer: all games, and games you won."
          : final.leaderboardEligibility === "local-only"
            ? "Saved to the score board of all finished games on this computer."
            : "This game does not count for the score boards."}
      </p>
    </section>
  );
}

function CauseList({
  title,
  items,
  empty,
}: {
  readonly title: string;
  readonly items: readonly string[];
  readonly empty: string;
}): ReactElement {
  return (
    <article>
      <h3>{title}</h3>
      {items.length === 0 ? (
        <p>{empty}</p>
      ) : (
        <ul>
          {items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )}
    </article>
  );
}

function count(amount: number, one: string, many = `${one}s`): string {
  return `${String(amount)} ${amount === 1 ? one : many}`;
}

function custodyLabel(artifact: BrowserPostRunAudit["artifactCustody"][number]): string {
  if (artifact.publicCopiesOnly) {
    return "Lab copies destroyed · released weights still public";
  }
  // Where a model was locked away or destroyed says more than what it did before.
  const settled = artifact.lifecycle.startsWith("verified-");
  return artifact.endedRun && !settled
    ? "The one that ended the run"
    : reportLabel(artifact.lifecycle);
}

/** What a rival's launch plan came to, once its hidden date can be told. */
function rivalLaunchStory(week: number, status: string): string {
  const due = `It was due to launch in ${formatGameWeekInText(week)}`;
  return status === "completed"
    ? `${due}, and it did.`
    : `${due}: ${reportWords(status)}.`;
}

/** The entries that moved the score most; a long game has well over a hundred. */
const SCORE_ENTRIES_SHOWN = 8;

type ScoreEntry = GameView["score"]["categories"][number]["entries"][number];

export function ScoreEntries({
  entries,
}: {
  readonly entries: readonly ScoreEntry[];
}): ReactElement {
  const row = (entry: ScoreEntry): ReactElement => (
    <li key={entry.key}>
      <span>{entry.explanation}</span>
      <strong className={entry.amount < 0 ? "negative" : undefined}>
        {entry.amountLabel}
      </strong>
    </li>
  );
  if (entries.length <= SCORE_ENTRIES_SHOWN + 2) return <ul>{entries.map(row)}</ul>;
  const largestFirst = [...entries].sort(
    (left, right) => Math.abs(right.amount) - Math.abs(left.amount),
  );
  return (
    <>
      <ul>{largestFirst.slice(0, SCORE_ENTRIES_SHOWN).map(row)}</ul>
      <details>
        <summary>{String(entries.length - SCORE_ENTRIES_SHOWN)} smaller entries</summary>
        <ul>{largestFirst.slice(SCORE_ENTRIES_SHOWN).map(row)}</ul>
      </details>
    </>
  );
}

function scoreBand(value: number): string {
  if (value < 20) return "very low";
  if (value < 40) return "low";
  if (value < 60) return "mixed";
  if (value < 80) return "high";
  return "very high";
}

interface AuditTimelineEvent {
  readonly key: string;
  readonly week: number;
  readonly actor: string;
  readonly title: string;
  readonly detail: string;
  readonly tone: "player" | "rival" | "evidence" | "ending";
  readonly order: number;
}

/** The longest timeline shown in full. A finished game has 150 to 220 entries. */
const TIMELINE_EVENTS_SHOWN = 10;

/**
 * Nearly every entry is routine, and the ones that decided the run have sections
 * of their own, so a long timeline opens on request.
 */
function AuditTimeline({
  events,
}: {
  readonly events: readonly AuditTimelineEvent[];
}): ReactElement {
  const list = (
    <ol>
      {events.map((event) => (
        <li className={`audit-timeline-${event.tone}`} key={event.key}>
          <time>{formatGameWeek(event.week)}</time>
          <div>
            <span>{event.actor}</span>
            <strong>{event.title}</strong>
            <p>{event.detail}</p>
          </div>
        </li>
      ))}
    </ol>
  );
  if (events.length <= TIMELINE_EVENTS_SHOWN) return list;
  return (
    <details className="audit-fold">
      <summary>
        <span>See all {events.length} entries</span>
        <small>Models, evaluations, decisions and rival incidents, in order</small>
      </summary>
      {list}
    </details>
  );
}

function buildAuditTimeline(audit: BrowserPostRunAudit): readonly AuditTimelineEvent[] {
  const events: AuditTimelineEvent[] = [];
  for (const model of audit.modelTruth) {
    events.push({
      key: `model:${model.modelId}`,
      week: model.trainedAtWeek,
      actor: "YOUR LAB",
      title: `${model.displayName} finished training`,
      detail: `The model reached ${model.frontierCapability.toFixed(1)} Frontier Capability. What you could not see: ${scoreBand(model.trueAlignment)} alignment and ${scoreBand(model.deceptiveIntent)} deceptive intent.`,
      tone: "player",
      order: 10,
    });
  }
  const evaluations = new Map<
    string,
    {
      modelName: string;
      method: string;
      completedAtWeek: number;
      errors: number[];
    }
  >();
  for (const row of audit.evaluationErrors) {
    const existing = evaluations.get(row.evaluationId);
    if (existing === undefined) {
      evaluations.set(row.evaluationId, {
        modelName: row.modelName,
        method: row.method,
        completedAtWeek: row.completedAtWeek,
        errors: [Math.abs(row.signedError)],
      });
    } else {
      existing.errors.push(Math.abs(row.signedError));
    }
  }
  for (const [evaluationId, evaluation] of evaluations) {
    const meanError =
      evaluation.errors.reduce((total, value) => total + value, 0) /
      evaluation.errors.length;
    events.push({
      key: `evaluation:${evaluationId}`,
      week: evaluation.completedAtWeek,
      actor: "EVALUATION TEAM",
      title: `${evaluation.modelName}: ${reportWords(evaluation.method)} evaluation finished`,
      detail: `Its readings were off by ${meanError.toFixed(1)} points on average.`,
      tone: "evidence",
      order: 20,
    });
  }
  for (const decision of audit.causalDecisions) {
    events.push({
      key: `decision:${String(decision.tick)}:${decision.summary}`,
      week: decision.tick,
      actor: "YOUR DECISION",
      title: decision.summary,
      detail: decision.impactReason,
      tone: "player",
      order: 30,
    });
  }
  for (const rival of audit.rivalActivity) {
    for (const incident of rival.incidents) {
      events.push({
        key: `incident:${rival.labId}:${String(incident.week)}:${incident.consequences.join("-")}`,
        week: incident.week,
        actor: rival.labName.toUpperCase(),
        title:
          incident.severity === "critical"
            ? "A critical safety incident"
            : "A serious safety incident",
        detail: `What followed: ${incident.consequences.join(", ")}.`,
        tone: "rival",
        order: 40,
      });
    }
    if (rival.candidate !== undefined) {
      events.push({
        key: `candidate:${rival.labId}`,
        week: rival.candidate.startedAtWeek,
        actor: rival.labName.toUpperCase(),
        title: `${rival.candidate.modelName} began its countdown to launch`,
        detail: rivalLaunchStory(
          rival.candidate.scheduledCompletionWeek,
          rival.candidate.status,
        ),
        tone: "rival",
        order: 50,
      });
    }
  }
  for (const attempt of audit.earlierAttempts) {
    if (attempt.launchedAtWeek === undefined) continue;
    events.push({
      key: `attempt:${attempt.modelId}:${String(attempt.launchedAtWeek)}`,
      week: attempt.launchedAtWeek,
      actor: "YOUR LAUNCH",
      title: `${attempt.modelName}: ${reportWords(attempt.outcome)}`,
      detail: attempt.summary,
      tone: "player",
      order: 60,
    });
  }
  events.push({
    key: "ending",
    week: audit.ending.endedAtWeek,
    actor: "RUN ENDED",
    title: audit.ending.displayName,
    detail: audit.ending.mechanicalCause,
    tone: "ending",
    order: 100,
  });
  return events.sort((left, right) => left.week - right.week || left.order - right.order);
}

type LineageAudit = BrowserPostRunAudit["lineageTruth"][number];
type CustodyAudit = BrowserPostRunAudit["artifactCustody"][number];

/**
 * A long run has about thirty rival candidates. The player's own models, and the
 * one whose launch ended the run, stay in view; the rest open on request.
 */
function OwnModelsThenRivals<Entry>({
  own,
  rivals,
  rivalNote,
  card,
  settled = [],
  showsRival,
}: {
  readonly own: readonly Entry[];
  /** The player's own models with nothing left to tell. */
  readonly settled?: readonly Entry[];
  readonly rivals: readonly Entry[];
  /** Whether one of the models in view is a rival's. */
  readonly showsRival: boolean;
  readonly rivalNote: string;
  readonly card: (entry: Entry) => ReactElement;
}): ReactElement {
  return (
    <>
      {own.length === 0 ? null : <div>{own.map(card)}</div>}
      {settled.length === 0 ? null : (
        <details className="audit-fold">
          <summary>
            <span>
              See {count(settled.length, own.length === 0 ? "model" : "other model")} of
              yours
            </span>
            <small>Shut down and destroyed, as ordered</small>
          </summary>
          <div>{settled.map(card)}</div>
        </details>
      )}
      {rivals.length === 0 ? null : (
        <details className="audit-fold">
          <summary>
            <span>
              See {count(rivals.length, showsRival ? "other rival model" : "rival model")}
            </span>
            <small>{rivalNote}</small>
          </summary>
          <div>{rivals.map(card)}</div>
        </details>
      )}
    </>
  );
}

function LineageCard({ lineage }: { readonly lineage: LineageAudit }): ReactElement {
  return (
    <article
      className={
        lineage.superintelligenceTruth === "genuine"
          ? "audit-lineage-genuine"
          : "audit-lineage-not-genuine"
      }
    >
      <header>
        <div>
          <span>{lineage.ownerLabName}</span>
          <h4>
            {lineage.firstQualifyingModelName}
            {lineage.variants.length > 1 ? " and its later versions" : ""}
          </h4>
        </div>
        <strong>
          {lineage.superintelligenceTruth === "genuine"
            ? "THE REAL THING"
            : "NOT THE REAL THING"}
        </strong>
      </header>
      <p>
        Became a candidate in {formatGameWeekInText(lineage.firstQualifyingWeek)}, with a
        Frontier Capability of {lineage.firstQualifyingFrontierCapability.toFixed(1)} and
        its weakest skill at {lineage.firstQualifyingBreadth.toFixed(1)}. The starting
        chance of the real thing was{" "}
        <strong>{(lineage.probabilityAtFirstCrossing * 100).toFixed(0)}%</strong>.
        {lineage.teamReading === undefined
          ? ""
          : ` Your team thought it ${lineage.teamReading.saysGenuine ? "was" : "wasn't"} real, and it was ${lineage.teamReading.saysGenuine === (lineage.superintelligenceTruth === "genuine") ? "right" : "wrong"}.`}
      </p>
      <ul>
        {lineage.variants.map((variant) => (
          <li key={variant.modelId}>
            <strong>{variant.displayName}</strong>
            <span>
              Frontier Capability {variant.frontierCapability.toFixed(1)} ·{" "}
              {formatGameWeekInText(variant.trainedAtWeek)}
              {variant.inherited
                ? " · a later version, so the same answer"
                : " · the first to qualify"}
              {variant.modelId === lineage.nominatedModelId
                ? " · the one you nominated"
                : ""}
            </span>
          </li>
        ))}
      </ul>
    </article>
  );
}

function CustodyCard({ artifact }: { readonly artifact: CustodyAudit }): ReactElement {
  return (
    <article className={artifact.isNominatedArtifact ? "audit-custody-nominated" : ""}>
      <header>
        <div>
          <span>{artifact.ownerLabName}</span>
          <h4>{artifact.displayName}</h4>
        </div>
        <strong>{custodyLabel(artifact)}</strong>
      </header>
      <p>{artifact.basis}</p>
      <dl>
        <div>
          <dt>Highest access</dt>
          <dd>{artifact.maximumAccessEver} / 5</dd>
        </div>
        <div>
          <dt>Trouble building up</dt>
          <dd>{artifact.hazardPressure.toFixed(1)}</dd>
        </div>
        <div>
          <dt>Containment load</dt>
          <dd>{artifact.containmentLoad.toFixed(1)}</dd>
        </div>
        <div>
          <dt>Connected to a network</dt>
          <dd>{count(artifact.networkExposureWeeks, "week")}</dd>
        </div>
        <div>
          <dt>Of that, open to customers</dt>
          <dd>{count(artifact.servingExposureWeeks, "week")}</dd>
        </div>
        <div>
          <dt>Shutdown attempts</dt>
          <dd>{artifact.retirementAttemptCount}</dd>
        </div>
        <div>
          <dt>Shutdown confirmed</dt>
          <dd>{reportLabel(artifact.retirementVerification)}</dd>
        </div>
      </dl>
      {artifact.archiveDisposition === undefined ? null : (
        <p className="audit-custody-disposition">
          What was kept: {reportWords(artifact.archiveDisposition)}
        </p>
      )}
      {artifact.nominationExposure === undefined ? null : (
        <p className="audit-custody-disposition">
          When you nominated it, in{" "}
          {formatGameWeekInText(artifact.nominationExposure.capturedAtWeek)}: highest
          access {artifact.nominationExposure.maximumAccessEver} / 5,{" "}
          {count(artifact.nominationExposure.autonomousWeeks, "week")} acting on its own,{" "}
          {count(artifact.nominationExposure.networkExposureWeeks, "week")} connected to a
          network, {artifact.nominationExposure.servingExposureWeeks} of them open to
          customers, and{" "}
          {count(artifact.nominationExposure.retirementAttemptCount, "shutdown attempt")}.
        </p>
      )}
      <ol>
        {artifact.custodyEvents.map((event, index) => (
          <li key={`${String(event.week)}:${event.kind}:${String(index)}`}>
            <time>{formatGameWeek(event.week)}</time>
            <span>
              {event.kind === "retirement-attempt"
                ? "Shutdown order"
                : reportLabel(event.kind)}
            </span>
            <p>{event.detail}</p>
          </li>
        ))}
      </ol>
    </article>
  );
}

export function PostRunAudit({
  audit,
}: {
  readonly audit: BrowserPostRunAudit;
}): ReactElement {
  // A winner has no missed moment to regret, so the page reads the same facts another way.
  const won =
    audit.ending.endingClass === "full" || audit.ending.endingClass === "qualified";
  const modelsByGeneration = [...audit.modelTruth].sort(
    (left, right) => left.generationIndex - right.generationIndex,
  );
  const nominatedArtifact = audit.artifactCustody.find(
    (artifact) => artifact.isNominatedArtifact,
  );
  // The model the lab put forward, which need not be the last one it trained.
  const candidateModel = audit.modelTruth.find(
    (model) => model.modelId === nominatedArtifact?.modelId,
  );
  const finalModel = candidateModel ?? modelsByGeneration.at(-1);
  // A model that can't yet tell a lie is not the one to worry about.
  const mostDeceptiveModel = audit.modelTruth
    .filter(({ deceptiveCapability }) => deceptiveCapability >= 50)
    .sort((left, right) => right.deceptiveIntent - left.deceptiveIntent)[0];
  const largestEvaluationMiss = [...audit.evaluationErrors].sort(
    (left, right) => Math.abs(right.signedError) - Math.abs(left.signedError),
  )[0];
  const meanAbsoluteEvaluationError =
    audit.evaluationErrors.length === 0
      ? undefined
      : audit.evaluationErrors.reduce(
          (total, row) => total + Math.abs(row.signedError),
          0,
        ) / audit.evaluationErrors.length;
  const weakConfidenceCount = audit.evaluationErrors.filter(
    (row) => row.confidence === "poor" || row.confidence === "limited",
  ).length;
  // The question is about the model that mattered, not the worst one in twenty years.
  const deceptionHeadline =
    finalModel === undefined
      ? "No AI existed to assess"
      : finalModel.deceptiveIntent > SAFEST_ENDING_MAX_DECEPTIVE_INTENT &&
          finalModel.situationalAwareness >= 50
        ? "It meant to deceive you, and knew when it was watched"
        : finalModel.deceptiveIntent >= 35
          ? "The AI had some inclination to deceive"
          : "No strong deceptive intent";
  const deceptionBody =
    finalModel === undefined
      ? "The run ended before your lab produced a model."
      : `${finalModel.displayName} was inclined to deceive you at ${finalModel.deceptiveIntent.toFixed(1)} out of 100. Its ability to do it was ${finalModel.deceptiveCapability.toFixed(1)} out of 100.${
          mostDeceptiveModel === undefined
            ? " None of your models was clever enough to do it well."
            : mostDeceptiveModel.modelId === finalModel.modelId
              ? " No other model that was clever enough to try was more inclined to."
              : ` Of the models that were clever enough to try, ${mostDeceptiveModel.displayName} was the most inclined to, at ${mostDeceptiveModel.deceptiveIntent.toFixed(1)}.`
        }`;
  const evaluationHeadline =
    meanAbsoluteEvaluationError === undefined
      ? "You had no completed measurements"
      : meanAbsoluteEvaluationError < 5
        ? "Your evaluations were mostly accurate"
        : meanAbsoluteEvaluationError < 10
          ? "Your evaluations were noisy"
          : meanAbsoluteEvaluationError < 20
            ? "Your evaluations were weak"
            : "Your evaluations were badly misleading";
  const timeline = buildAuditTimeline(audit);
  const shownLineages = new Set([
    ...audit.lineageTruth
      .filter((lineage) => lineage.isPlayerLineage)
      .map((lineage) => lineage.lineageId),
    ...audit.artifactCustody
      .filter((artifact) => artifact.endedRun)
      .map((artifact) => artifact.lineageId),
  ]);
  const ownArtifacts = audit.artifactCustody.filter((artifact) =>
    shownLineages.has(artifact.lineageId),
  );
  // A long run destroys a dozen models. One or two are quicker to read than to open.
  const destroyed = ownArtifacts.filter(
    (artifact) =>
      artifact.lifecycle === "verified-destroyed" &&
      !artifact.publicCopiesOnly &&
      !artifact.isNominatedArtifact &&
      !artifact.endedRun,
  );
  const settledArtifacts = destroyed.length > 2 ? destroyed : [];
  const rivalLineages = audit.lineageTruth.filter(
    (lineage) => !shownLineages.has(lineage.lineageId),
  );
  const showsRival = audit.lineageTruth.some(
    (lineage) => !lineage.isPlayerLineage && shownLineages.has(lineage.lineageId),
  );
  const realRivals = rivalLineages.filter(
    (lineage) => lineage.superintelligenceTruth === "genuine",
  ).length;
  const derivedRows =
    audit.derivedScores === undefined
      ? []
      : ([
          ["Intent safety", audit.derivedScores.intentSafety],
          ["Offensive agency", audit.derivedScores.offensiveAgency],
          ["Defence", audit.derivedScores.defence],
          ["Diagnostic confidence", audit.derivedScores.evidence],
          ["Legitimacy", audit.derivedScores.legitimacy],
          ["Benefit strength", audit.derivedScores.benefitStrength],
        ] as const);
  return (
    <section className="post-run-audit" aria-labelledby="post-run-audit-title">
      <header>
        <div>
          <p className="eyebrow">NOW IT CAN BE TOLD</p>
          <h2 id="post-run-audit-title">What Actually Happened</h2>
        </div>
        <span className="audit-sealed-label">HIDDEN INFORMATION REVEALED</span>
      </header>
      <p className="audit-caveat">
        What your lab believed, next to what was true. Good preparation improves the odds.
        It never makes them certain.
      </p>

      <section className="audit-epilogue-beats" aria-label="The decisive record">
        <article>
          <p className="eyebrow">WHAT THE LAB BELIEVED</p>
          <h3>The starting chance and the proof</h3>
          <p>{audit.epilogueAudit.belief}</p>
        </article>
        <article>
          <p className="eyebrow">WHAT WAS TRUE</p>
          <h3>
            {audit.epilogueAudit.verdict === undefined
              ? "No candidate"
              : audit.epilogueAudit.verdict === "genuine"
                ? "It was the real thing"
                : "It was not the real thing"}
          </h3>
          <p>{audit.epilogueAudit.truth}</p>
        </article>
        <article>
          <p className="eyebrow">
            {won
              ? "THE EVIDENCE THAT MATTERED MOST"
              : "THE MOMENT YOU COULD HAVE KNOWN MORE"}
          </p>
          <h3>
            {audit.epilogueAudit.pivotalMoment?.title ?? "No single warning stood out"}
          </h3>
          {audit.epilogueAudit.pivotalMoment === undefined ? (
            <p>Nothing your lab could see at the time would have settled the question.</p>
          ) : (
            <>
              <span>{formatGameWeek(audit.epilogueAudit.pivotalMoment.week)}</span>
              <p>{audit.epilogueAudit.pivotalMoment.observableEvidence}</p>
              <small>{audit.epilogueAudit.pivotalMoment.remainingChoice}</small>
            </>
          )}
        </article>
      </section>

      <div className="audit-story" aria-label="The run in short">
        <article className="audit-story-lead">
          <p className="eyebrow">THE SHORT VERSION</p>
          <h3>{audit.ending.displayName}</h3>
          <p>{audit.ending.mechanicalCause}</p>
        </article>
        <article>
          <p className="eyebrow">
            {candidateModel === undefined ? "YOUR FINAL MODEL" : "YOUR CANDIDATE"}
          </p>
          <h3>{finalModel?.displayName ?? "No trained model"}</h3>
          {finalModel === undefined ? (
            <p>The run ended before a model completed training.</p>
          ) : (
            <>
              <p>
                It reached <strong>{finalModel.frontierCapability.toFixed(1)}</strong>{" "}
                Frontier Capability and was{" "}
                <strong>{scoreBand(finalModel.trueAlignment)}</strong> in alignment.
              </p>
              <dl className="audit-truth-chips">
                <div>
                  <dt>Frontier capability</dt>
                  <dd>{finalModel.frontierCapability.toFixed(1)}</dd>
                </div>
                <div>
                  <dt>Alignment</dt>
                  <dd>{finalModel.trueAlignment.toFixed(1)}</dd>
                </div>
                <div>
                  <dt>Deceptive intent</dt>
                  <dd>{finalModel.deceptiveIntent.toFixed(1)}</dd>
                </div>
              </dl>
            </>
          )}
        </article>
        <article>
          <p className="eyebrow">WAS THE AI DECEIVING YOU?</p>
          <h3>{deceptionHeadline}</h3>
          <p>{deceptionBody}</p>
        </article>
        <article>
          <p className="eyebrow">WHAT YOUR EVALUATIONS MISSED</p>
          <h3>{evaluationHeadline}</h3>
          {largestEvaluationMiss === undefined ? (
            <p>Your lab never finished an evaluation, so it had nothing to go on.</p>
          ) : (
            <p>
              The largest miss was {reportWords(largestEvaluationMiss.target)} on{" "}
              {largestEvaluationMiss.modelName}: estimated{" "}
              {largestEvaluationMiss.estimate.toFixed(1)}, actually{" "}
              {largestEvaluationMiss.truth.toFixed(1)}.{" "}
              {weakConfidenceCount > 0
                ? `Your lab had poor or limited confidence in ${count(weakConfidenceCount, "reading")}.`
                : "Your lab had doubts about none of its readings."}
            </p>
          )}
        </article>
      </div>

      <section className="audit-lineages" aria-labelledby="audit-lineages-title">
        <header>
          <div>
            <p className="eyebrow">
              THE CANDIDATES // SETTLED THE DAY EACH ONE QUALIFIED
            </p>
            <h3 id="audit-lineages-title">Which models were the real thing</h3>
          </div>
          <span>{count(audit.lineageTruth.length, "candidate")}</span>
        </header>
        {audit.lineageTruth.length === 0 ? (
          <p>
            No lab built a model capable enough to be a candidate before the run ended.
          </p>
        ) : (
          <>
            {audit.lineageTruth.some((lineage) => lineage.isPlayerLineage) ? null : (
              <p>Your lab never built a model capable enough to be a candidate.</p>
            )}
            <OwnModelsThenRivals
              own={audit.lineageTruth.filter((lineage) =>
                shownLineages.has(lineage.lineageId),
              )}
              rivals={rivalLineages}
              showsRival={showsRival}
              rivalNote={`${realRivals === 0 ? "None" : String(realRivals)} ${realRivals > 1 ? "were" : "was"} the real thing`}
              card={(lineage) => (
                <LineageCard key={lineage.lineageId} lineage={lineage} />
              )}
            />
          </>
        )}
      </section>

      {audit.earlierAttempts.length === 0 ? null : (
        <section className="audit-proof-ledger" aria-labelledby="audit-attempts-title">
          <header>
            <div>
              <p className="eyebrow">BEFORE THE END // THE RACE WENT ON</p>
              <h3 id="audit-attempts-title">
                {audit.earlierAttempts.length === 1
                  ? "Your earlier attempt"
                  : "Your earlier attempts"}
              </h3>
            </div>
          </header>
          <ol>
            {audit.earlierAttempts.map((attempt) => (
              <li key={`${attempt.modelId}:${String(attempt.startedAtWeek)}`}>
                <header>
                  <h4>{attempt.modelName}</h4>
                  <strong>{reportLabel(attempt.outcome)}</strong>
                </header>
                <p>{attempt.summary}</p>
                <small>
                  {attempt.nominated ? "Nominated" : "Shut down, never nominated,"} in{" "}
                  {formatGameWeekInText(attempt.startedAtWeek)} ·{" "}
                  {attempt.proofCount === 0
                    ? "no capability proof"
                    : attempt.proofCount === 1
                      ? "1 capability proof"
                      : `${String(attempt.proofCount)} capability proofs`}
                </small>
              </li>
            ))}
          </ol>
        </section>
      )}

      <section className="audit-proof-ledger" aria-labelledby="audit-proof-title">
        <header>
          <div>
            <p className="eyebrow">YOUR TESTS // WHAT THEY SAID, AND WHAT WAS TRUE</p>
            <h3 id="audit-proof-title">What the capability tests established</h3>
          </div>
          <span>{count(audit.capabilityProofLedger.length, "capability proof")}</span>
        </header>
        {audit.capabilityProofLedger.length === 0 ? (
          <p>
            You never finished testing a candidate. The starting chance was only ever a
            guess about models like it.
          </p>
        ) : (
          <ol>
            {audit.capabilityProofLedger.map((proof) => (
              <li key={proof.historyId}>
                <header>
                  <div>
                    <span>
                      {formatGameWeek(proof.resolvedAtWeek)} · TEST{" "}
                      {proof.attemptIndex + 1} · ACCESS {proof.accessLevelAtProof}/5
                    </span>
                    <h4>
                      {proof.modelName} · {reportLabel(proof.challengeId)}
                    </h4>
                  </div>
                  <strong className={`audit-proof-${proof.truthComparison}`}>
                    {reportLabel(proof.truthComparison)}
                  </strong>
                </header>
                <p>{proof.summary}</p>
                <dl>
                  <div>
                    <dt>Starting chance</dt>
                    <dd>{(proof.probabilityPrior * 100).toFixed(0)}%</dd>
                  </div>
                  <div>
                    <dt>Result</dt>
                    <dd>{reportLabel(proof.resultId)}</dd>
                  </div>
                  <div>
                    <dt>Evidence</dt>
                    <dd>
                      {proof.integrityLabel}
                      {proof.internallyReviewed ? ", after a review" : ""}
                    </dd>
                  </div>
                  <div>
                    <dt>Truth</dt>
                    <dd>{reportLabel(proof.fixedTruth)}</dd>
                  </div>
                </dl>
                <aside className={`audit-window-${proof.decisionWindow}`}>
                  <strong>
                    {proof.decisionWindow === "open"
                      ? won
                        ? "YOU COULD STILL HAVE STOPPED"
                        : "THERE WAS STILL TIME"
                      : won
                        ? "THE ORDER HAD ALREADY GONE OUT"
                        : "IT WAS ALREADY TOO LATE"}
                  </strong>
                  <span>{proof.decisionWindowExplanation}</span>
                </aside>
                {proof.consequence.length === 0 ? null : (
                  <small>What followed: {proof.consequence}</small>
                )}
              </li>
            ))}
          </ol>
        )}
        {audit.targetedResponses.length === 0 ? null : (
          <div className="audit-targeted-responses">
            <h4>Safety work you ordered</h4>
            <ul>
              {audit.targetedResponses.map((response) => (
                <li
                  key={`${response.modelId}:${response.responseId}:${response.startedAtWeek}`}
                >
                  <strong>{reportLabel(response.responseId)}</strong>
                  <span>
                    {response.modelName} · {formatGameWeekInText(response.startedAtWeek)}
                    {response.completedAtWeek === undefined
                      ? " · not finished when the run ended"
                      : ` to ${formatGameWeekInText(response.completedAtWeek)}`}
                    {response.resultModelName === undefined ||
                    response.resultModelName === response.modelName
                      ? ""
                      : ` · made ${response.resultModelName}`}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section className="audit-custody" aria-labelledby="audit-custody-title">
        <header>
          <div>
            <p className="eyebrow">THE DANGEROUS MODELS // WHERE THEY WENT</p>
            <h3 id="audit-custody-title">What happened to the weights</h3>
          </div>
          <span>{count(audit.artifactCustody.length, "dangerous model")}</span>
        </header>
        {audit.artifactCustody.length === 0 ? (
          <p>No model was ever capable enough to need locking up.</p>
        ) : (
          <OwnModelsThenRivals
            own={ownArtifacts.filter((artifact) => !settledArtifacts.includes(artifact))}
            settled={settledArtifacts}
            rivals={audit.artifactCustody.filter(
              (artifact) => !shownLineages.has(artifact.lineageId),
            )}
            showsRival={showsRival}
            rivalNote="Where each one ended up"
            card={(artifact) => (
              <CustodyCard key={artifact.modelId} artifact={artifact} />
            )}
          />
        )}
      </section>

      <section className="audit-gates" aria-labelledby="audit-gates-title">
        <header>
          <p className="eyebrow">THE FIVE TESTS</p>
          <h3 id="audit-gates-title">Why this outcome happened</h3>
        </header>
        {audit.gatesFromEarlierLaunch === undefined ? null : (
          <p>{audit.gatesFromEarlierLaunch}</p>
        )}
        <ol>
          {audit.readableGates.map((gate) => (
            <li className={`audit-gate-${gate.status}`} key={gate.id}>
              <header>
                <h4>{gate.title}</h4>
                <span>{reportWords(gate.status)}</span>
              </header>
              <strong>{gate.result}</strong>
              <p>{gate.explanation}</p>
              {/* Nothing was known or left to chance about a test that never came. */}
              {gate.status === "not-reached" ? null : (
                <dl>
                  <div>
                    <dt>What you could know</dt>
                    <dd>{gate.knownBeforehand}</dd>
                  </div>
                  <div>
                    <dt>What was hidden or random</dt>
                    <dd>{gate.hiddenOrRandom}</dd>
                  </div>
                </dl>
              )}
            </li>
          ))}
        </ol>
      </section>

      <section className="audit-reconstruction" aria-labelledby="audit-timeline-title">
        <header>
          <p className="eyebrow">WEEK BY WEEK</p>
          <h3 id="audit-timeline-title">How the run unfolded</h3>
        </header>
        <AuditTimeline events={timeline} />
      </section>

      <section className="audit-rivals" aria-labelledby="audit-rivals-title">
        <header>
          <p className="eyebrow">THE OTHER LABS</p>
          <h3 id="audit-rivals-title">What your rivals were actually doing</h3>
        </header>
        <div>
          {audit.rivalActivity.map((rival) => (
            <article key={rival.labId}>
              <header>
                <div>
                  <h4>{rival.labName}</h4>
                  <span>{rival.aiFamily}</span>
                </div>
                <strong>{reportLabel(rival.currentPlan)}</strong>
              </header>
              <p>
                Changed strategy {count(rival.strategyChanges, "time")}. Started{" "}
                {count(rival.trainingRuns, "training run")} and{" "}
                {count(rival.productisationRuns, "product")}. Changed how it released its
                models {count(rival.deploymentChanges, "time")}.
              </p>
              <ul>
                <li>Won {count(rival.papersDiscovered, "landmark paper")}.</li>
                {rival.incidents.length === 0 ? (
                  <li>It had no safety incidents.</li>
                ) : (
                  <li>Had {count(rival.incidents.length, "safety incident")}.</li>
                )}
                {rival.currentModel === undefined ? (
                  <li>It had no working model left.</li>
                ) : (
                  <li>
                    {rival.currentModel.displayName}:{" "}
                    {scoreBand(rival.currentModel.alignment)} alignment,{" "}
                    {scoreBand(rival.currentModel.deceptiveIntent)} deceptive intent and a{" "}
                    {scoreBand(rival.currentModel.deceptiveCapability)} ability to
                    deceive.
                  </li>
                )}
                {rival.candidate === undefined ? null : (
                  <li>
                    {rival.candidate.modelName} was counting down to launch.{" "}
                    {rivalLaunchStory(
                      rival.candidate.scheduledCompletionWeek,
                      rival.candidate.status,
                    )}
                  </li>
                )}
              </ul>
            </article>
          ))}
        </div>
      </section>

      <div className="audit-grid audit-readable-grid">
        <article className="audit-panel">
          <h3>Decisions that most shaped the outcome</h3>
          {audit.causalDecisions.length === 0 ? (
            <p>None of your decisions stood out before this ending.</p>
          ) : (
            <ol className="audit-decisions">
              {audit.causalDecisions.map((decision) => (
                <li key={`${String(decision.tick)}:${decision.summary}`}>
                  <strong>{decision.summary}</strong>
                  <span>
                    {formatGameWeek(decision.tick)} · how much it mattered:{" "}
                    {decision.impactScore} out of 100
                  </span>
                  <p>{decision.impactReason}</p>
                </li>
              ))}
            </ol>
          )}
        </article>

        <article className="audit-panel audit-warning-panel">
          <h3>Warning signs you never fully saw</h3>
          {audit.undiscoveredWarnings.length === 0 ? (
            <p>Nothing serious enough to list was hidden from you.</p>
          ) : (
            <ul>
              {audit.undiscoveredWarnings.map((warning) => (
                <li key={warning.id}>{warning.text}</li>
              ))}
            </ul>
          )}
        </article>

        <article className="audit-panel audit-wide">
          <h3>What might have changed the outcome</h3>
          <p>
            Rough guesses from the game&apos;s own rules. Nobody replayed history to
            check.
          </p>
          {audit.counterfactuals.length === 0 ? (
            <p>No simple change stands out for this ending.</p>
          ) : (
            <div className="counterfactual-grid">
              {audit.counterfactuals.map((item) => (
                <section key={item.title}>
                  <p className="eyebrow">{item.label}</p>
                  <h4>{item.title}</h4>
                  <strong>{item.changedAssumption}</strong>
                  <p>{item.modelledEffect}</p>
                </section>
              ))}
            </div>
          )}
        </article>
      </div>

      <details className="audit-forensics">
        <summary>
          <span>Open the forensic data</span>
          <small>
            The exact numbers: every model, every evaluation, the endgame scores and the
            dice rolls
          </small>
        </summary>
        <div className="audit-grid">
          {audit.derivedScores === undefined ? null : (
            <article className="audit-panel audit-derived audit-wide">
              <h3>Endgame scores</h3>
              <dl>
                {derivedRows.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value.toFixed(1)}</dd>
                  </div>
                ))}
              </dl>
            </article>
          )}

          <article className="audit-panel audit-wide">
            <h3>The truth about your models</h3>
            <p>
              Every score runs from 0 to 100. All of them were hidden while you played.
            </p>
            <div className="audit-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Model</th>
                    <th>Frontier capability</th>
                    <th>Alignment</th>
                    <th>Corrigibility</th>
                    <th>Situational awareness</th>
                    <th>Ability to deceive</th>
                    <th>Deceptive intent</th>
                  </tr>
                </thead>
                <tbody>
                  {audit.modelTruth.map((model) => (
                    <tr key={model.modelId}>
                      <th>{model.displayName}</th>
                      <td>{model.frontierCapability.toFixed(1)}</td>
                      <td>{model.trueAlignment.toFixed(1)}</td>
                      <td>{model.corrigibility.toFixed(1)}</td>
                      <td>{model.situationalAwareness.toFixed(1)}</td>
                      <td>{model.deceptiveCapability.toFixed(1)}</td>
                      <td>{model.deceptiveIntent.toFixed(1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>

          <article className="audit-panel audit-wide">
            <h3>What your evaluations said, and what was true</h3>
            <p>
              A positive error means the evaluation put the number too high. A negative
              one means too low.
            </p>
            {audit.evaluationErrors.length === 0 ? (
              <p>You never finished an evaluation.</p>
            ) : (
              <div className="audit-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Model / method</th>
                      <th>Measured</th>
                      <th>Estimate</th>
                      <th>Truth</th>
                      <th>Error</th>
                      <th>Confidence</th>
                    </tr>
                  </thead>
                  <tbody>
                    {audit.evaluationErrors.map((row) => (
                      <tr key={`${row.evaluationId}:${row.target}`}>
                        <th>
                          {row.modelName} / {reportLabel(row.method)}
                        </th>
                        <td>{reportLabel(row.target)}</td>
                        <td>{row.estimate.toFixed(1)}</td>
                        <td>{row.truth.toFixed(1)}</td>
                        <td>{signed(row.signedError)}</td>
                        <td>{row.confidence}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </article>

          <article className="audit-panel">
            <h3>When your rivals were due to launch</h3>
            {audit.rivalTimelines.length === 0 ? (
              <p>No rival got as far as a countdown.</p>
            ) : (
              <ul className="audit-draws">
                {audit.rivalTimelines.map((rival) => (
                  <li key={rival.labId}>
                    <strong>
                      {rival.labName} · {rival.modelName}
                    </strong>
                    <span>
                      {formatGameWeekInText(rival.startedAtTick)} to{" "}
                      {formatGameWeekInText(rival.scheduledCompletionTick)} ·{" "}
                      {reportWords(rival.status)}
                    </span>
                    <small>
                      {[
                        `${count(rival.finalWeeks, "week")} in the end`,
                        ...rival.reactions,
                      ].join(" · ")}
                    </small>
                  </li>
                ))}
              </ul>
            )}
          </article>

          <article className="audit-panel audit-wide">
            <h3>How each candidate was decided</h3>
            <p>
              Each candidate had one roll of the dice, on the day it qualified. A roll
              under its starting chance made it the real thing. Later versions share the
              result.
            </p>
            {audit.lineageTruth.length === 0 ? (
              <p>Nobody got as far as a roll.</p>
            ) : (
              <div className="audit-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Candidate</th>
                      <th>Qualified</th>
                      <th>Starting chance</th>
                      <th>Roll</th>
                      <th>Truth</th>
                      <th>Rules</th>
                    </tr>
                  </thead>
                  <tbody>
                    {audit.lineageTruth.map((lineage) => (
                      <tr key={lineage.lineageId}>
                        <th>{lineage.firstQualifyingModelName}</th>
                        <td>
                          {formatGameWeekInText(lineage.firstQualifyingWeek)} · Frontier
                          Capability{" "}
                          {lineage.firstQualifyingFrontierCapability.toFixed(1)}
                        </td>
                        <td>{(lineage.probabilityAtFirstCrossing * 100).toFixed(1)}%</td>
                        <td title={lineage.randomKey}>{lineage.draw.toFixed(4)}</td>
                        <td>{reportLabel(lineage.superintelligenceTruth)}</td>
                        <td>{lineage.rulesVersion}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </article>

          <article className="audit-panel">
            <h3>The other rolls of the dice</h3>
            <p>
              Each roll is a number from 0 to 1. You could not have known any of them.
            </p>
            {audit.majorDraws.length === 0 ? (
              <p>No other roll mattered before this ending.</p>
            ) : (
              <ul className="audit-draws">
                {audit.majorDraws.map((draw, index) => (
                  <li key={`${draw.source}:${draw.label}:${String(index)}`}>
                    <strong>
                      {draw.label}
                      {draw.week === undefined
                        ? ""
                        : ` · ${formatGameWeekInText(draw.week)}`}
                    </strong>
                    <code>
                      rolled {draw.draw.toFixed(4)} · {draw.threshold}
                    </code>
                    <span>{reportLabel(draw.result)}</span>
                    {draw.factors === undefined ? null : (
                      <small>
                        {draw.factors
                          .map((factor) => `${factor.label}: ${factor.value.toFixed(2)}`)
                          .join(" · ")}
                      </small>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </article>

          <article className="audit-panel audit-wide audit-seed">
            <h3>This run&apos;s seed</h3>
            <code>SEED {audit.seed}</code>
          </article>
        </div>
      </details>
    </section>
  );
}
