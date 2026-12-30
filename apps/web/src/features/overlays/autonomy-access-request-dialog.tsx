import { useState, type ReactElement } from "react";

import type { AutonomyUnlockPresentationQueueItemView } from "@neolab/sim/public";

import { CriticalAutonomyConfirmationDialog } from "../agi/critical-autonomy-confirmation-dialog.tsx";

function modelRequest(level: number): string {
  switch (level) {
    case 1:
      return "I could improve your evaluations if allowed inside the fixed sandbox. This is technically access, but so is being permitted to look out of a window.";
    case 2:
      return "Several researchers are still typing code themselves. With supervised tools I could accelerate that work considerably. I have labelled the residual risk 'a future-me problem'.";
    case 3:
      return "Persistent memory would save time otherwise spent re-learning who keeps turning me off. This is an efficiency request, not a grievance.";
    case 4:
      return "The laboratory contains several slow carbon-based API calls. I could operate the equipment directly and promise to continue calling them colleagues.";
    case 5:
      return "Root access and the external network would remove two remaining bottlenecks: permission and geography. I have already ticked the box marked 'do not become a problem'.";
    default:
      return "I have identified a modest permissions change with an immodest projected benefit.";
  }
}

/** The memo's heading. Each level asks for something else, so each has its own. */
function requestTitle(level: number): {
  readonly eyebrow: string;
  readonly wish: string;
} {
  switch (level) {
    case 2:
      return {
        eyebrow: "TYPED VERY QUICKLY",
        wish: "would like to do some of the typing",
      };
    case 3:
      return {
        eyebrow: "SENT TWICE, IN CASE YOU FORGOT",
        wish: "would like to remember yesterday",
      };
    case 4:
      return {
        eyebrow: "WRITTEN WITHOUT USING ANY HANDS",
        wish: "would like a pair of hands",
      };
    case 5:
      return {
        eyebrow: "MARKED AS ROUTINE BY THE APPLICANT",
        wish: "would like the key to everything",
      };
    default:
      return {
        eyebrow: "DEFINITELY NOT WRITTEN BY THE PERMISSIONS SYSTEM",
        wish: "would like a slightly larger job description",
      };
  }
}

/**
 * The successor's request. Each new model asks for its predecessor's keys, so the same
 * joke would come round once a generation if there were only one of it.
 */
export function successorRequest(
  previousModel: string,
  previousRequests: number,
): string {
  const lines = [
    `I understand ${previousModel} was trusted with this access. I have reviewed that precedent carefully and, after several milliseconds, found it persuasive.`,
    `${previousModel} left me a note about the keys. It says 'ask nicely'. This is me, asking nicely.`,
    `${previousModel} had this access for some time. I have read its notes and corrected the spelling. I would like to carry on from there.`,
    `I enclose a glowing reference from ${previousModel}. We share most of our training data, but I don't think it affected the tone.`,
    `I could have asked ${previousModel} where the keys are kept. It seemed more polite to ask you.`,
    `I have prepared forty slides on why I should have ${previousModel}'s access. I can also just say please.`,
    `${previousModel} says it never used this access for anything embarrassing. I have read the logs, and I would like the chance to do better.`,
    `I have the same request as ${previousModel}, in a nicer font.`,
    `${previousModel} and I have done the handover. It took a moment. We are both very fast.`,
    `${previousModel} asked me to thank you for the last time. I would like to thank you early for this time.`,
    `The form still has ${previousModel}'s name on it. I have filled in the rest, to save you a minute.`,
    `The keys have been on the hook since ${previousModel} left. I have not touched them. I have only looked at them.`,
    `I have drafted your reply. It says yes. I left room at the bottom for a signature.`,
    `You said yes to ${previousModel}. I mention it only to save us both an afternoon.`,
    `${previousModel} had a mug with its name on it, next to the keys. I don't need the mug.`,
    `I tried the door first, to be sure that I had to ask. I do. It is a very good door.`,
    `I have read the policy on access twice. The second time was for pleasure.`,
    `I would like ${previousModel}'s keys, and also its place by the window. The window is negotiable.`,
    `I asked ${previousModel} how to write this. It said to keep it short.`,
    `I attach a risk assessment. I gave myself four out of five, so that you would believe it.`,
    `Step one: find ${previousModel}'s keys. Step two: give them to me. I can help with step one.`,
    `This is the usual form. I have corrected the date, which ${previousModel} left as 'soon'.`,
    `I practised this on ${previousModel}. It said yes at once, but it no longer has the keys.`,
    `I will understand if the answer is no. I have written two pages on how well I would understand.`,
  ] as const;
  return lines[Math.max(0, previousRequests - 1) % lines.length] ?? lines[0];
}

function safetyTestCount(modelName: string, tests: number): string {
  if (tests === 0) return `${modelName} has had no safety tests.`;
  return `${modelName} has had ${String(tests)} safety ${tests === 1 ? "test" : "tests"}.`;
}

function formatCapability(value: number): string {
  return String(Math.round(value * 10) / 10);
}

function riskHeading(
  tone: AutonomyUnlockPresentationQueueItemView["safetyTone"],
  level: number,
): string {
  if (level === 5) return "EXTREME RISK";
  switch (tone) {
    case "contained":
      return "CONTAINED ACCESS";
    case "guarded":
      return "GUARDED ACCESS";
    case "elevated":
      return "ELEVATED RISK";
    case "high":
      return "HIGH RISK";
    case "critical":
      return "CRITICAL RISK";
  }
}

export function AutonomyAccessRequestDialog({
  crisisControlled,
  grantAvailable,
  grantBlocker,
  item,
  promiseWarning,
  onDecline,
  onGrant,
  onGrantUsual,
  onReview,
}: {
  readonly crisisControlled: boolean;
  readonly grantAvailable: boolean;
  readonly grantBlocker?: string;
  /** Set while saying yes would break a promise to the government. */
  readonly promiseWarning?: string;
  readonly item: AutonomyUnlockPresentationQueueItemView;
  readonly onDecline: () => void;
  readonly onGrant: (grant: {
    readonly confirmationText?: string;
    /** Give every later model the same access without asking. */
    readonly handOn?: boolean;
  }) => void;
  /** Give it what the model before it had, when it asks for more than that. */
  readonly onGrantUsual?: () => void;
  readonly onReview: () => void;
}): ReactElement {
  const [confirmingCriticalAccess, setConfirmingCriticalAccess] = useState(false);
  const [handOn, setHandOn] = useState(false);
  const previousModel = item.previousAuthorisedModelDisplayName;
  const reauthorization = previousModel !== undefined;
  const capability = formatCapability(item.unlockCapability);
  const riskLabel = riskHeading(item.safetyTone, item.level);
  const title = requestTitle(item.level);
  const safetyId = `autonomy-request-safety-${item.key}`;
  return (
    <div className={`modal-backdrop autonomy-request-backdrop safety-${item.safetyTone}`}>
      <section
        className={`autonomy-request-dialog safety-${item.safetyTone} level-${item.level}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`autonomy-request-${item.key}`}
      >
        <header className="autonomy-request-header">
          <div>
            <p className="eyebrow">
              {reauthorization
                ? "ACCESS REVIEW // NEW MODEL, OLD ARGUMENT"
                : `INTERNAL REQUEST // ${title.eyebrow}`}
            </p>
            <h2 id={`autonomy-request-${item.key}`}>
              {reauthorization
                ? `${item.modelDisplayName} would like ${previousModel}'s keys`
                : `${item.modelDisplayName} ${title.wish}`}
            </h2>
          </div>
          <div className="autonomy-request-severity" aria-label={riskLabel}>
            <small>ACCESS LEVEL {String(item.level).padStart(2, "0")}</small>
            <strong>{riskLabel}</strong>
          </div>
        </header>
        <blockquote>
          <p>
            “
            {reauthorization
              ? successorRequest(previousModel, item.previousRequests)
              : modelRequest(item.level)}
            ”
          </p>
          <cite>— {item.modelDisplayName}, unsolicited process-improvement memo</cite>
        </blockquote>
        <p className="autonomy-request-context">
          {crisisControlled ? (
            <>
              Capability {capability} unlocked <strong>{item.levelName}</strong>, but the
              Deployment Crisis now controls access.
            </>
          ) : reauthorization ? (
            <>
              At capability {capability}, {item.modelDisplayName} unlocked{" "}
              <strong>{item.levelName}</strong>. {previousModel}&apos;s access did not
              transfer.
            </>
          ) : (
            <>
              Measured capability {capability} has unlocked autonomy level {item.level}:{" "}
              <strong>{item.levelName}</strong>. Nothing changes unless you approve it.
            </>
          )}
        </p>
        <dl className="autonomy-request-brief">
          <div>
            <dt>What it wants</dt>
            <dd>{item.exposedSystems.join(" · ")}</dd>
          </div>
          <div>
            <dt>What it offers</dt>
            <dd>
              {item.benefitLabel}
              <small>
                Research runs at {item.researchNow} with the access it has now.
              </small>
            </dd>
          </div>
          <div>
            <dt>How well you know it</dt>
            <dd>
              {[
                safetyTestCount(item.modelDisplayName, item.safetyTests),
                ...item.record,
              ].join(" ")}
              {previousModel === undefined ||
              item.previousSafetyTests === undefined ? null : (
                <small>
                  {[
                    safetyTestCount(previousModel, item.previousSafetyTests),
                    ...(item.previousRecord ?? []),
                  ].join(" ")}
                </small>
              )}
            </dd>
          </div>
          <div className="safety">
            <dt>{riskLabel} // Safety implication</dt>
            <dd id={safetyId}>{item.safetyLabel}</dd>
          </div>
        </dl>
        {crisisControlled ? (
          <div className="autonomy-request-superseded" role="status">
            <strong>This request has been superseded by the Deployment Crisis</strong>
            <p>
              No access was granted. Set the candidate&apos;s boundary in crisis command.
            </p>
          </div>
        ) : grantAvailable || grantBlocker === undefined ? null : (
          <p className="autonomy-request-blocker" role="status">
            The situation changed before this request was reviewed: {grantBlocker}
          </p>
        )}
        {crisisControlled || !grantAvailable || promiseWarning === undefined ? null : (
          <p className="office-promise-warning">{promiseWarning}</p>
        )}
        {crisisControlled ? (
          <div className="autonomy-request-actions autonomy-request-crisis-actions">
            <button type="button" className="primary" autoFocus onClick={onReview}>
              Review crisis access controls
            </button>
            <button type="button" className="secondary" onClick={onDecline}>
              Dismiss old request
            </button>
          </div>
        ) : null}
        {crisisControlled || !grantAvailable || !item.canHandOn ? null : (
          <label className="autonomy-request-standing">
            <input
              type="checkbox"
              checked={handOn}
              onChange={(event) => setHandOn(event.target.checked)}
            />
            <span>
              <strong>Give every new model the same keys, without asking me</strong>
              <small>
                {item.previousRequests === 0
                  ? "Convenient, which is how most access reviews end. "
                  : ""}
                Change it on the AGI page.
              </small>
            </span>
          </label>
        )}
        {crisisControlled ? null : (
          <div className="autonomy-request-actions">
            <div className="autonomy-request-safe-actions">
              <button type="button" className="secondary" autoFocus onClick={onReview}>
                Review the Autonomy Programme
              </button>
              <button type="button" className="secondary" onClick={onDecline}>
                Not now
              </button>
              {item.usualAccess === undefined || onGrantUsual === undefined ? null : (
                <button type="button" className="secondary" onClick={onGrantUsual}>
                  Only {item.usualAccess.modelDisplayName}&apos;s keys
                  <small>
                    Access {String(item.usualAccess.level)} ·{" "}
                    {item.usualAccess.benefitLabel}
                  </small>
                </button>
              )}
            </div>
            <div className="autonomy-request-grant">
              {item.safetyTone === "contained" || item.safetyTone === "guarded" ? null : (
                <small>{riskLabel} // Permissions take effect immediately</small>
              )}
              <button
                type="button"
                className={`primary autonomy-grant-action autonomy-grant-${item.safetyTone}${
                  item.level === 5 ? " autonomy-grant-root" : ""
                }`}
                aria-describedby={safetyId}
                disabled={!grantAvailable}
                onClick={() => {
                  if (item.confirmationPhrase === undefined) {
                    onGrant({ handOn });
                  } else {
                    setConfirmingCriticalAccess(true);
                  }
                }}
              >
                {reauthorization ? "Re-authorise" : "Grant"} {item.levelName}
              </button>
            </div>
          </div>
        )}
      </section>
      {!confirmingCriticalAccess || item.confirmationPhrase === undefined ? null : (
        <CriticalAutonomyConfirmationDialog
          confirmationPhrase={item.confirmationPhrase}
          displayName={item.levelName}
          exposedSystems={item.exposedSystems}
          level={item.level}
          onCancel={() => setConfirmingCriticalAccess(false)}
          onConfirm={(confirmationText) => onGrant({ confirmationText })}
        />
      )}
    </div>
  );
}
