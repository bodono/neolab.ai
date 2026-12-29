import { useState, type ReactElement } from "react";

import {
  COALITION_MECHANIC_ENABLED,
  formatValuation,
  type CoalitionAssetKind,
  type GameView,
  type RivalWorldView,
} from "@neolab/sim/public";

import {
  coalitionProjectCommand,
  proposeCoalitionCommand,
  ratifyCoalitionCommand,
} from "../../app/command-builders.ts";
import { majorProjectActionLabel } from "../../app/major-projects.ts";
import type { BrowserGameRuntime } from "../../runtime/index.ts";
import { MechanicHelp } from "../help/mechanic-help.tsx";
import { formatCapabilityScore } from "../models/capability-format.ts";
import { PixelPortrait } from "../portraits/pixel-portrait.tsx";
import { GovernmentOfficePanel } from "./government-office-panel.tsx";
import { PactAndSecretsPanel } from "./pact-and-secrets-panel.tsx";
import { PublicProgrammesPanel } from "./public-programmes-panel.tsx";

function label(value: string): string {
  return value.replaceAll("-", " ");
}

/** What stands between a lab with all four works and its next nomination. */
function nominationLabel(view: GameView): string {
  const { artifacts, declarationCooldown } = view.models.candidateCustody;
  if (declarationCooldown !== undefined) {
    const weeks = declarationCooldown.remainingWeeks;
    return `nominations paused for ${String(weeks)} ${weeks === 1 ? "week" : "weeks"}`;
  }
  const ready = artifacts.filter(({ legalActions }) => legalActions.includes("nominate"));
  const [only] = ready;
  if (only === undefined) return "needs a strong enough model";
  return ready.length === 1
    ? `${only.displayName} is ready to nominate`
    : `${String(ready.length)} models are ready to nominate`;
}

function playerCandidateProgrammeLabel(view: GameView): string {
  const candidate = view.meta.raceEscalation.playerCandidate;
  if (candidate !== undefined) {
    return candidate.nominated
      ? `Candidate live · ${candidate.stageLabel}`
      : `${candidate.stageLabel.slice(0, 1).toUpperCase()}${candidate.stageLabel.slice(1)}`;
  }
  const components = view.models.candidateProgramme.components;
  const complete = components.filter(
    (component) => component.status === "complete",
  ).length;
  const building = components.filter(
    (component) => component.status === "in-progress",
  ).length;
  if (complete === components.length) {
    return `${String(complete)}/${String(components.length)} works complete · ${nominationLabel(view)}`;
  }
  if (complete === 0 && building === 0) {
    return `0/${String(components.length)} works · not started`;
  }
  return `${String(complete)}/${String(components.length)} complete${
    building === 0 ? "" : ` · ${String(building)} building`
  }`;
}

function rivalCandidateProgrammeLabel(rival: RivalWorldView): string {
  if (rival.candidateCountdown !== undefined) {
    return `Candidate live · ${rival.candidateCountdown.stageLabel} · ${rival.candidateCountdown.estimateLabel} to deployment`;
  }
  const { building, completed } = rival.candidateWorks;
  if (completed === 0 && building === 0) {
    return "0/4 works · no programme detected";
  }
  // Its strong models may all be sitting under alarms, which nobody outside can see.
  if (completed === 4) return "4/4 works complete · no model it dares to launch yet";
  return `${String(completed)}/4 complete${
    building === 0 ? "" : ` · ${String(building)} building`
  }`;
}

/**
 * The race banner reports the leading rival's actual visible position. Its title
 * names the player's own candidate once there is one; the rest stays the rival's.
 */
function raceStatusTitle(view: GameView): string {
  const race = view.meta.raceEscalation;
  const leader = race.leader;
  if (race.playerCandidate?.nominated === true) {
    const rival =
      leader?.countdownLabel === undefined
        ? ""
        : `. ${leader.labName} has one too: ${leader.countdownLabel}`;
    return `Your candidate is live: ${race.playerCandidate.stageLabel}${rival}`;
  }
  if (leader === undefined) return "No rival lab is in the field";
  if (leader.phase === "countdown") {
    return `${leader.labName} is deploying an AGI candidate${
      leader.countdownLabel === undefined ? "" : ` — ${leader.countdownLabel}`
    }`;
  }
  if (leader.phase === "programme") {
    return `${leader.labName} has ${String(leader.worksComplete)} of ${String(
      leader.worksTotal,
    )} candidate works standing`;
  }
  if (playerLeads(leader)) {
    return `You are out in front. ${leader.labName} is closest behind`;
  }
  if (leader.capabilityRange === undefined) {
    return "Nobody outside the labs knows who is ahead";
  }
  return playerIsLevel(leader)
    ? `You and ${leader.labName} are neck and neck`
    : `${leader.labName} leads the field`;
}

type RaceLeader = NonNullable<GameView["meta"]["raceEscalation"]["leader"]>;

/** True only when the player's measured best is above everything the rival might have. */
function playerLeads(leader: RaceLeader): boolean {
  return (
    leader.phase === "capability" &&
    leader.playerCapability !== undefined &&
    leader.capabilityRange !== undefined &&
    leader.playerCapability > leader.capabilityRange[1]
  );
}

/** The player's best sits in the upper half of our guess, so either could be ahead. */
function playerIsLevel(leader: RaceLeader): boolean {
  if (
    leader.phase !== "capability" ||
    leader.playerCapability === undefined ||
    leader.capabilityRange === undefined
  ) {
    return false;
  }
  const [low, high] = leader.capabilityRange;
  return leader.playerCapability >= (low + high) / 2 && leader.playerCapability <= high;
}

function raceStatusMarker(view: GameView): string {
  const leader = view.meta.raceEscalation.leader;
  if (leader?.phase === "countdown") return "COUNTDOWN LIVE";
  if (leader?.phase === "programme") {
    return `${String(leader.worksComplete)}/${String(leader.worksTotal)} WORKS`;
  }
  if (leader?.capabilityRange !== undefined) {
    const [low, high] = leader.capabilityRange;
    return `EST ${String(Math.round(low))}–${String(Math.round(high))}`;
  }
  return "NO CAPABILITY SIGNAL";
}

/** A strong model is not a nominated one, and only a nomination starts a countdown. */
function nobodyNominated(view: GameView): string {
  return view.meta.raceEscalation.playerCandidate?.nominated === true
    ? "No other lab has nominated a model yet, as far as we know."
    : "No lab has nominated a model yet, as far as we know.";
}

function raceStatusBody(view: GameView): string {
  const leader = view.meta.raceEscalation.leader;
  if (leader === undefined) return "No rival lab is currently in the field.";
  if (leader.phase === "countdown") {
    return `${leader.labName} has a candidate. Its deployment countdown is running.`;
  }
  if (leader.phase === "programme") {
    const building =
      leader.worksBuilding > 0
        ? `, with ${String(leader.worksBuilding)} more under construction`
        : "";
    if (leader.worksComplete >= leader.worksTotal) {
      return `${leader.labName} has finished all four works. The next model it trains could start the clock.`;
    }
    return `${leader.labName}: ${String(leader.worksComplete)}/${String(
      leader.worksTotal,
    )} works complete${building}. The clock starts once all four stand and a model is strong enough.`;
  }
  const confidence =
    leader.capabilityConfidence === undefined
      ? ""
      : ` at ${leader.capabilityConfidence} confidence`;
  if (playerLeads(leader) && leader.playerCapability !== undefined) {
    return `Your best model measures ${formatCapabilityScore(leader.playerCapability)}, above our highest guess for ${leader.labName}${confidence}. They will have noticed.`;
  }
  if (playerIsLevel(leader) && leader.playerCapability !== undefined) {
    return `Your best model measures ${formatCapabilityScore(leader.playerCapability)}, and theirs could be better or worse${confidence}. They are wondering about yours, too.`;
  }
  if (leader.capabilityRange === undefined) {
    return `No rival has shown the world enough to be measured. ${nobodyNominated(view)}`;
  }
  return `${leader.labName} leads current estimates${confidence}. ${nobodyNominated(view)}`;
}

function raceStatusProgress(view: GameView): number {
  const leader = view.meta.raceEscalation.leader;
  if (leader === undefined) return 0;
  if (leader.phase === "countdown") {
    return leader.countdownUrgency === "imminent"
      ? 98
      : leader.countdownUrgency === "urgent"
        ? 90
        : 80;
  }
  const works =
    ((leader.worksComplete + leader.worksBuilding * 0.5) / leader.worksTotal) * 70;
  const capability =
    leader.capabilityRange === undefined
      ? 0
      : Math.min(
          10,
          ((leader.capabilityRange[0] + leader.capabilityRange[1]) / 200) * 10,
        );
  return Math.min(78, works + capability);
}

/** Where a window that names a rival sends the player on this page. */
export function rivalCardId(labId: string): string {
  return `rival-card-${labId}`;
}

function CompetitiveIntelligence({
  focusedRivalId,
  view,
}: {
  readonly focusedRivalId?: string;
  readonly view: GameView;
}): ReactElement {
  // While a candidate is live, that is the model the race is about.
  const candidateId = view.meta.raceEscalation.playerCandidate?.modelId;
  const currentPlayerModel =
    view.models.cards.find((model) => model.modelId === candidateId) ??
    view.models.cards.find((model) => model.isCurrentModel);

  return (
    <section className="console-panel rival-operations" aria-labelledby="rivals-title">
      <header className="panel-heading">
        <div>
          <p className="eyebrow">COMPETITIVE INTELLIGENCE</p>
          <h2 id="rivals-title">The AGI race</h2>
        </div>
        <div className="panel-heading-tools">
          <MechanicHelp label="Intelligence estimates">
            Your figures are current estimates. Rival figures are intelligence ranges;
            better intelligence narrows them.
          </MechanicHelp>
          <span>Five labs</span>
        </div>
      </header>
      <div className="rival-score-grid" aria-label="Competitive intelligence scoreboard">
        <article className="rival-score-card player-score-card">
          <header className="rival-score-identity">
            <PixelPortrait
              className="rival-leader-portrait"
              subjectId={view.identity.leaderId}
              name={view.identity.leaderName}
              altText={`${view.identity.leaderName}, leader of ${view.identity.labName}`}
            />
            <div>
              <span>Your lab</span>
              <strong>{view.identity.labName}</strong>
              <small className="rival-leader-name">{view.identity.leaderName}</small>
              <small>
                {currentPlayerModel?.displayName ??
                  `${view.identity.aiName} · no evaluated model`}
              </small>
            </div>
          </header>
          <div className="rival-score-value">
            <strong>
              {currentPlayerModel === undefined
                ? "—"
                : formatCapabilityScore(currentPlayerModel.frontierCapabilityEstimate)}
            </strong>
            <span>/ 100</span>
          </div>
          <p>
            {currentPlayerModel === undefined
              ? "Train and evaluate a model to establish a score"
              : `${currentPlayerModel.capabilityConfidence} confidence · ${
                  currentPlayerModel.modelId === candidateId
                    ? "nominated model"
                    : "evaluated model"
                }`}
          </p>
          <dl className="rival-score-facts">
            <div>
              <dt>Market valuation</dt>
              <dd>{view.finance.valuation.markLabel}</dd>
              <small>Current market mark</small>
            </div>
          </dl>
          <div
            className={`rival-programme-status${
              view.meta.raceEscalation.playerCandidate?.nominated === true
                ? " candidate-live"
                : view.models.candidateProgramme.components.some(
                      (component) =>
                        component.status === "complete" ||
                        component.status === "in-progress",
                    )
                  ? " programme-active"
                  : ""
            }`}
          >
            <span>AGI programme</span>
            <strong>{playerCandidateProgrammeLabel(view)}</strong>
          </div>
        </article>
        {view.world.rivals.map((rival) => (
          <article
            key={rival.labId}
            id={rivalCardId(rival.labId)}
            className={`rival-score-card${
              rival.labId === focusedRivalId ? " focused-rival-score-card" : ""
            }`}
          >
            <header className="rival-score-identity">
              <PixelPortrait
                className="rival-leader-portrait"
                subjectId={rival.leaderId}
                name={rival.leaderName}
                altText={`${rival.leaderName}, leader of ${rival.labName}`}
              />
              <div>
                <span>
                  {rival.labId === focusedRivalId ? "Rival · from notice" : "Rival"}
                </span>
                <strong>{rival.labName}</strong>
                <small className="rival-leader-name">{rival.leaderName}</small>
                <small>{rival.aiName}</small>
              </div>
            </header>
            <div className="rival-score-value">
              <strong>
                {rival.latestCapabilitySignal === undefined
                  ? "—"
                  : `${rival.latestCapabilitySignal.estimateRange[0].toFixed(
                      0,
                    )}–${rival.latestCapabilitySignal.estimateRange[1].toFixed(0)}`}
              </strong>
              <span>/ 100</span>
            </div>
            <p>
              {rival.latestCapabilitySignal === undefined
                ? "No reliable public estimate yet"
                : `${rival.latestCapabilitySignal.confidence} confidence · intelligence range`}
            </p>
            <dl className="rival-score-facts">
              <div>
                <dt>Reported valuation</dt>
                <dd>{rival.reportedValuation.label}</dd>
                <small>Quarterly rumour range</small>
              </div>
            </dl>
            <div
              className={`rival-programme-status${
                rival.candidateCountdown !== undefined
                  ? " candidate-live"
                  : rival.candidateWorks.completed > 0 ||
                      rival.candidateWorks.building > 0
                    ? " programme-active"
                    : ""
              }`}
            >
              <span>AGI programme</span>
              <strong>{rivalCandidateProgrammeLabel(rival)}</strong>
            </div>
            {rival.formerStars.length === 0 ? null : (
              <p className="rival-former-stars">
                {rival.formerStars.map(({ displayName }) => displayName).join(" and ")}{" "}
                left you for this lab. It works {String(rival.formerStarsPercent)}%
                faster, for up to {String(rival.formerStars[0]?.weeksLeft ?? 0)} more
                weeks.
              </p>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}

export function WorldWorkspace({
  focusedRivalId,
  onOpenDecision,
  runtime,
  view,
}: {
  readonly focusedRivalId?: string;
  readonly onOpenDecision: (instanceId: string) => void;
  readonly runtime: BrowserGameRuntime;
  readonly view: GameView;
}): ReactElement {
  const [coalitionInvites, setCoalitionInvites] = useState<readonly string[]>([]);
  const [governmentMember, setGovernmentMember] = useState(false);
  const [independentBodyMember, setIndependentBodyMember] = useState(false);
  const [assetSelection, setAssetSelection] = useState("");
  const [notice, setNotice] = useState<string>();
  const proposalCommand = proposeCoalitionCommand(
    view,
    coalitionInvites,
    governmentMember,
    independentBodyMember,
  );
  const proposalValidation = runtime.validate(proposalCommand);
  const coalition = view.world.coalition;
  const availableAssetOptions = coalition?.assetOptions.filter(
    (option) => option.available,
  );
  const defaultAssetOption =
    availableAssetOptions?.find((option) => option.uniqueToPlayer) ??
    availableAssetOptions?.[0];
  const effectiveAssetSelection =
    assetSelection ||
    (defaultAssetOption === undefined
      ? ""
      : `${defaultAssetOption.contributorLabId}|${defaultAssetOption.assetKind}`);
  const [assetContributorId, assetKindValue] = effectiveAssetSelection.split("|");
  const assetKind = assetKindValue as CoalitionAssetKind | undefined;
  const activeCoalitionProjects = view.facilities.projects.filter(
    (project) => project.kind === "coalition" && project.status !== "completed",
  );

  function dispatch(command: Parameters<BrowserGameRuntime["dispatch"]>[0]): void {
    try {
      runtime.dispatch(command);
      setNotice("Action recorded. The institutional machinery has begun moving.");
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : String(cause));
    }
  }

  return (
    <div className="world-workspace">
      <section
        className="console-panel race-escalation-panel"
        aria-labelledby="race-escalation-title"
      >
        <header className="panel-heading">
          <div>
            <p className="eyebrow">GLOBAL RACE PRESSURE // COMPETITORS DO NOT WAIT</p>
            <h2 id="race-escalation-title">{raceStatusTitle(view)}</h2>
          </div>
          <strong>{raceStatusMarker(view)}</strong>
        </header>
        <p>{raceStatusBody(view)}</p>
        <div
          className="race-escalation-track"
          role="progressbar"
          aria-label={raceStatusBody(view)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(raceStatusProgress(view))}
        >
          <i style={{ width: `${String(raceStatusProgress(view))}%` }} />
        </div>
      </section>
      <CompetitiveIntelligence
        view={view}
        {...(focusedRivalId === undefined ? {} : { focusedRivalId })}
      />
      <GovernmentOfficePanel
        view={view}
        runtime={runtime}
        onOpenDecision={onOpenDecision}
      />
      <PactAndSecretsPanel view={view} runtime={runtime} />
      <PublicProgrammesPanel view={view} runtime={runtime} />
      {/* TODO(coalition-redesign): board hidden while the mechanic is
          disabled; the panel and its styles stay for the redesign. */}
      {COALITION_MECHANIC_ENABLED && (
        <section
          className="console-panel coalition-board"
          aria-labelledby="coalition-title"
        >
          <header className="panel-heading">
            <div>
              <p className="eyebrow">THE HARD ROUTE</p>
              <h2 id="coalition-title">Coalition board</h2>
            </div>
            <span>{coalition?.status.toUpperCase() ?? "NO CHARTER"}</span>
          </header>
          {coalition === undefined ? (
            <div className="coalition-proposal">
              <p>
                Coalitions require trust, shared protocols, verification, contributions,
                and 20 Aura.
              </p>
              <fieldset>
                <legend>Invite signatories</legend>
                {view.world.proposalCandidates.map((candidate) => (
                  <label key={candidate.labId}>
                    <input
                      type="checkbox"
                      checked={coalitionInvites.includes(candidate.labId)}
                      onChange={(event) =>
                        setCoalitionInvites((current) =>
                          event.target.checked
                            ? [...current, candidate.labId]
                            : current.filter((id) => id !== candidate.labId),
                        )
                      }
                    />
                    <span>{candidate.labName}</span>
                    <small>{candidate.aiName}</small>
                  </label>
                ))}
              </fieldset>
              <div className="institution-options">
                <label>
                  <input
                    type="checkbox"
                    checked={governmentMember}
                    onChange={(event) => setGovernmentMember(event.target.checked)}
                  />
                  Government charter member
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={independentBodyMember}
                    onChange={(event) => setIndependentBodyMember(event.target.checked)}
                  />
                  Independent verification body
                </label>
              </div>
              <button
                className="primary"
                type="button"
                disabled={!proposalValidation.ok}
                title={
                  proposalValidation.ok
                    ? proposalValidation.preview.summary
                    : proposalValidation.errors.map((error) => error.message).join(" · ")
                }
                onClick={() => dispatch(proposalCommand)}
              >
                Propose coalition
              </button>
              {proposalValidation.ok ? null : (
                <small className="coalition-blockers">
                  {proposalValidation.errors.map((error) => error.message).join(" · ")}
                </small>
              )}
            </div>
          ) : (
            <>
              <div className="coalition-identity">
                <p>
                  {coalition.memberNames.join(" · ")}
                  {coalition.governmentMember ? " · Government" : ""}
                  {coalition.independentBodyMember ? " · Independent body" : ""}
                </p>
                <span>{coalition.activeWeeks}/26 minimum weeks</span>
              </div>
              <div className="coalition-metrics">
                {[
                  ["Charter clarity", coalition.charterClarity],
                  ["Shared protocol", coalition.sharedProtocolQuality],
                  ["Verification", coalition.verification],
                  ["Aura invested", coalition.formationAuraSpent],
                ].map(([metric, value]) => (
                  <article key={metric}>
                    <span>{metric}</span>
                    <strong>{value}</strong>
                  </article>
                ))}
              </div>
              <div className="coalition-checklist">
                {coalition.checks.map((check) => (
                  <div
                    key={check.id}
                    className={check.satisfied ? "complete" : undefined}
                  >
                    <i aria-hidden="true">{check.satisfied ? "✓" : "·"}</i>
                    <span>{label(check.id)}</span>
                    <small>{check.detail}</small>
                  </div>
                ))}
              </div>
              {activeCoalitionProjects.length === 0 ? null : (
                <div className="coalition-active-projects">
                  {activeCoalitionProjects.map((project) => (
                    <span key={project.projectId}>
                      {project.displayName} · {project.status} · {project.progressLabel}
                    </span>
                  ))}
                </div>
              )}
              <div className="coalition-project-grid">
                {coalition.projectOptions.map((option) => (
                  <article key={option.projectType}>
                    <h3>{option.displayName}</h3>
                    <p>
                      {formatValuation(option.cashCostMillions)} · {option.auraCost} Aura
                      · {option.durationWeeks}w
                    </p>
                    <button
                      className="secondary"
                      type="button"
                      disabled={!option.available}
                      title={option.blockers.join(" · ")}
                      onClick={() =>
                        dispatch(
                          coalitionProjectCommand(
                            view,
                            coalition.coalitionId,
                            option.projectType,
                          ),
                        )
                      }
                    >
                      {majorProjectActionLabel(
                        view,
                        "Commission",
                        "Add to project queue",
                        { weeks: option.durationWeeks },
                      )}
                    </button>
                  </article>
                ))}
              </div>
              <div className="asset-contribution">
                <label>
                  Signatory asset
                  <select
                    value={effectiveAssetSelection}
                    onChange={(event) => setAssetSelection(event.target.value)}
                  >
                    {coalition.assetOptions.map((option) => (
                      <option
                        key={`${option.contributorLabId}:${option.assetKind}`}
                        value={`${option.contributorLabId}|${option.assetKind}`}
                        disabled={!option.available}
                      >
                        {option.contributorName} · {label(option.assetKind)}
                        {option.uniqueToPlayer ? " · UNIQUE" : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  className="secondary"
                  type="button"
                  disabled={assetContributorId === "" || assetKind === undefined}
                  onClick={() =>
                    dispatch(
                      coalitionProjectCommand(
                        view,
                        coalition.coalitionId,
                        "asset-contribution",
                        assetContributorId,
                        assetKind,
                      ),
                    )
                  }
                >
                  {majorProjectActionLabel(
                    view,
                    "Verify contribution",
                    "Add verification to queue",
                  )}
                </button>
              </div>
              <button
                className="primary ratify-button"
                type="button"
                disabled={!coalition.eligible}
                onClick={() =>
                  dispatch(ratifyCoalitionCommand(view, coalition.coalitionId))
                }
              >
                Ratify charter
              </button>
            </>
          )}
          {notice === undefined ? null : <p className="world-notice">{notice}</p>}
        </section>
      )}
    </div>
  );
}
