import { Fragment, useState, type ReactElement } from "react";

import { formatValuation, type GameView } from "@neolab/sim/public";

import {
  buildRoundTheClockCommand,
  cancelProjectCommand,
  moveQueuedProjectCommand,
} from "../../app/command-builders.ts";
import type { BrowserGameRuntime } from "../../runtime/index.ts";
import { MechanicHelp } from "../help/mechanic-help.tsx";

type ProjectView = GameView["facilities"]["projects"][number];

function projectKindLabel(kind: ProjectView["kind"]): string {
  switch (kind) {
    case "agi-component":
      return "Candidate Programme";
    case "training":
      return "Model training";
    case "evaluation":
      return "Model evaluation";
    case "anomaly-investigation":
      return "Anomaly follow-up";
    case "productisation":
      return "Release engineering";
    case "fundraising":
      return "Fundraising";
    case "lobbying":
      return "Government work";
    case "coalition":
      return "Coalition work";
    case "construction":
      return "Construction";
    case "crisis":
      return "Crisis response";
  }
}

function projectSubjectLine(project: ProjectView): string {
  const kind = projectKindLabel(project.kind);
  return project.subjectLabel === undefined ? kind : `${kind} · ${project.subjectLabel}`;
}

/**
 * Calling work off costs nothing until a week of it has been done, so that is
 * one click. Stopping work under way throws money away, so it asks once more.
 */
function CallOffControl({
  project,
  runtime,
  view,
}: {
  readonly project: ProjectView;
  readonly runtime: BrowserGameRuntime;
  readonly view: GameView;
}): ReactElement | null {
  const [asking, setAsking] = useState(false);
  const cancellation = project.cancellation;
  if (cancellation === undefined) return null;
  const callOff = (): void => {
    runtime.dispatch(cancelProjectCommand(view, project.projectId));
  };
  if (cancellation.mode === "refund") {
    return (
      <button
        className="major-project-action"
        type="button"
        aria-label={`Call off ${project.displayName}`}
        title={cancellation.notes.join(" ")}
        onClick={callOff}
      >
        Call off
        {cancellation.refundLabel === undefined
          ? ""
          : ` · ${cancellation.refundLabel} back`}
      </button>
    );
  }
  if (!asking) {
    return (
      <button
        className="major-project-action"
        type="button"
        aria-label={`Stop ${project.displayName}`}
        onClick={() => setAsking(true)}
      >
        Stop
      </button>
    );
  }
  return (
    <div className="major-project-stop" role="group" aria-label="Confirm">
      <p>Nothing is refunded. {cancellation.notes.join(" ")}</p>
      <button className="major-project-action danger" type="button" onClick={callOff}>
        Stop it
      </button>
      <button
        className="major-project-action"
        type="button"
        autoFocus
        onClick={() => setAsking(false)}
      >
        Keep going
      </button>
    </div>
  );
}

/**
 * Money can hurry a big building. It costs a lot, and it costs some of the lab's
 * control for good, so it says both and asks once more.
 */
function RoundTheClockControl({
  project,
  runtime,
  view,
}: {
  readonly project: ProjectView;
  readonly runtime: BrowserGameRuntime;
  readonly view: GameView;
}): ReactElement | null {
  const [asking, setAsking] = useState(false);
  const terms = project.roundTheClock;
  if (terms === undefined) return null;
  if (terms.on) return <small>Being built day and night</small>;
  const price = formatValuation(terms.costMillions);
  if (!asking || terms.blocker !== undefined) {
    return (
      <>
        <button
          className="major-project-action"
          type="button"
          aria-label={`Build ${project.displayName} day and night`}
          disabled={terms.blocker !== undefined}
          onClick={() => setAsking(true)}
        >
          Build day and night · {price}
        </button>
        {terms.blocker === undefined ? null : <small>{terms.blocker}.</small>}
      </>
    );
  }
  return (
    <div className="major-project-stop" role="group" aria-label="Build day and night">
      <p>
        Ready in {terms.weeksLeftAfter} weeks, {terms.weeksSaved} sooner. Some checks will
        be left for the morning and forgotten: Practical Control −{terms.controlCost}, for
        good.
      </p>
      <button
        className="major-project-action"
        type="button"
        onClick={() => {
          runtime.dispatch(buildRoundTheClockCommand(view, project.projectId));
          setAsking(false);
        }}
      >
        Pay {price}
      </button>
      <button
        className="major-project-action"
        type="button"
        autoFocus
        onClick={() => setAsking(false)}
      >
        Let them sleep
      </button>
    </div>
  );
}

export function MajorProjectsPanel({
  runtime,
  view,
}: {
  readonly runtime: BrowserGameRuntime;
  readonly view: GameView;
}): ReactElement {
  const capacity = view.facilities.capacity;
  const activeProjects = view.facilities.projects
    .filter(
      (project) =>
        project.majorProjectSlotsReserved > 0 &&
        (project.status === "active" || project.status === "paused"),
    )
    .sort(
      (left, right) => Number(left.kind === "crisis") - Number(right.kind === "crisis"),
    );
  // The crisis floor can commit the lab beyond its slot total; the overflow
  // renders as explicit surge cards rather than vanishing or reading "7/5".
  const surgeSlots = Math.max(
    0,
    capacity.occupiedMajorProjectSlots - capacity.majorProjectSlots,
  );
  const queuedProjects = view.facilities.projects.filter(
    (project) => project.majorProjectSlotsReserved > 0 && project.status === "queued",
  );
  const slotAssignments = [
    ...activeProjects
      .filter((project) => project.kind !== "crisis")
      .flatMap((project) =>
        Array.from(
          { length: project.majorProjectSlotsReserved },
          (_, reservationIndex) => ({
            kind: "project" as const,
            project,
            reservationIndex,
          }),
        ),
      ),
    ...(capacity.recoveryMajorProjectSlots === 1 ? [{ kind: "recovery" as const }] : []),
    ...activeProjects
      .filter((project) => project.kind === "crisis")
      .flatMap((project) =>
        Array.from(
          { length: project.majorProjectSlotsReserved },
          (_, reservationIndex) => ({
            kind: "project" as const,
            project,
            reservationIndex,
          }),
        ),
      ),
  ];
  const overflowAssignments = slotAssignments.slice(capacity.majorProjectSlots);
  const overflowIsCrisisSurge =
    overflowAssignments.length > 0 &&
    overflowAssignments.every(
      (assignment) =>
        assignment.kind === "project" && assignment.project.kind === "crisis",
    );
  const slotName = (slotIndex: number, isCrisis: boolean): string =>
    slotIndex >= capacity.majorProjectSlots
      ? `${isCrisis ? "Surge" : "Overflow"} ${String(slotIndex - capacity.majorProjectSlots + 1)}`
      : `Slot ${String(slotIndex + 1)}`;
  // Only occupied slots earn a full card; free capacity is summarised by the
  // slot meter so an idle lab does not read as a wall of identical empty cards.
  const occupiedSlots = slotAssignments
    .slice(0, capacity.majorProjectSlots + surgeSlots)
    .map((assignment, slotIndex) => ({ assignment, slotIndex }));
  const freeSlots = Math.max(0, capacity.majorProjectSlots - occupiedSlots.length);
  const spareWeeks = capacity.spareSlots.find(
    ({ startsInWeeks }) => startsInWeeks === 0,
  )?.forWeeks;
  const slotMarkers = Array.from(
    { length: capacity.majorProjectSlots + surgeSlots },
    (_, slotIndex) => {
      const assignment = slotAssignments[slotIndex];
      const isCrisis =
        assignment?.kind === "project" && assignment.project.kind === "crisis";
      const state =
        assignment === undefined
          ? "free"
          : isCrisis
            ? "crisis"
            : assignment.kind === "recovery"
              ? "recovery"
              : "in use";
      const occupant =
        assignment === undefined
          ? ""
          : assignment.kind === "recovery"
            ? " · Post-retirement recovery"
            : ` · ${assignment.project.displayName}`;
      return {
        key: slotIndex,
        className: `${state === "in use" ? "occupied" : state}${
          slotIndex >= capacity.majorProjectSlots ? " surge" : ""
        }`,
        label: `${slotName(slotIndex, isCrisis)}: ${state}${occupant}`,
      };
    },
  );
  const capacityState =
    capacity.occupiedMajorProjectSlots === 0
      ? "idle"
      : capacity.occupiedMajorProjectSlots >= capacity.majorProjectSlots
        ? "full"
        : "active";
  const capacityStatus =
    capacityState === "idle"
      ? "ALL SLOTS FREE"
      : capacityState === "full"
        ? "ALL SLOTS BUSY"
        : "WORK IN PROGRESS";

  return (
    <section
      className={`console-panel major-projects-panel capacity-${capacityState}`}
      aria-labelledby="major-projects-title"
    >
      <header className="panel-heading">
        <div>
          <p className="eyebrow">EXECUTIVE CAPACITY // CONCURRENT WORK</p>
          <h2 id="major-projects-title">Major projects</h2>
        </div>
        <div className="panel-heading-tools">
          <div className={`major-project-capacity-status ${capacityState}`}>
            <strong>{capacityStatus}</strong>
            <span>
              {Math.min(capacity.occupiedMajorProjectSlots, capacity.majorProjectSlots)}/
              {capacity.majorProjectSlots} slots in use
              {surgeSlots === 0
                ? ""
                : ` · +${String(surgeSlots)} ${overflowIsCrisisSurge ? "crisis surge" : "emergency overload"}`}
              {queuedProjects.length === 0
                ? ""
                : ` · ${String(queuedProjects.length)} queued`}
            </span>
          </div>
          <MechanicHelp label="Major-project slots">
            Training, evaluations, construction, fundraising and crisis work each use a
            slot. Queued work starts in order. A two-slot project keeps the first free
            slot until a second opens, but work that ends before then may use it.
          </MechanicHelp>
        </div>
      </header>

      <div className={`major-project-free-slots${freeSlots === 0 ? " none-free" : ""}`}>
        <ol className="major-project-slot-meter" aria-label="Slot usage">
          {slotMarkers.map((marker) => (
            <li className={marker.className} key={marker.key} title={marker.label}>
              <span className="sr-only">{marker.label}</span>
            </li>
          ))}
        </ol>
        <p>
          {freeSlots === 0 ? (
            <>
              <strong>No free slots.</strong> New work waits in the queue until a slot
              opens.
            </>
          ) : capacity.slotsHeldFor !== undefined ? (
            <>
              <strong>
                {freeSlots} slot{freeSlots === 1 ? "" : "s"} free, held for{" "}
                {capacity.slotsHeldFor.displayName},
              </strong>{" "}
              which needs {capacity.slotsHeldFor.slotsNeeded}.{" "}
              {spareWeeks === undefined
                ? "Move other work ahead of it to use the slot now."
                : `Work of up to ${String(spareWeeks)} week${spareWeeks === 1 ? "" : "s"} can use the slot meanwhile. To start anything longer, move it ahead.`}
            </>
          ) : (
            <>
              <strong>
                {freeSlots} slot{freeSlots === 1 ? "" : "s"} free
              </strong>{" "}
              for training, evaluations, construction or fundraising. Start each from its
              own workspace.
            </>
          )}
        </p>
        <small>
          {capacity.baseMajorProjectSlots} to begin with ·{" "}
          {capacity.facilityBonusMajorProjectSlots} from facilities ·{" "}
          {capacity.maximumMajorProjectSlots} at most
        </small>
      </div>

      {occupiedSlots.length === 0 ? null : (
        <div className="major-project-slot-grid">
          {occupiedSlots.map(({ assignment, slotIndex }) => {
            const isSurge = slotIndex >= capacity.majorProjectSlots;
            const isCrisis =
              assignment.kind === "project" && assignment.project.kind === "crisis";
            const isRecovery = assignment.kind === "recovery";
            return (
              <article
                className={`occupied${isCrisis ? " crisis" : ""}${isRecovery ? " recovery" : ""}${isSurge ? " surge" : ""}`}
                key={slotIndex}
              >
                <header>
                  <span>{slotName(slotIndex, isCrisis).toUpperCase()}</span>
                  <strong>
                    {isCrisis ? "CRISIS" : isRecovery ? "RECOVERY" : "IN USE"}
                  </strong>
                </header>
                {assignment.kind === "recovery" ? (
                  <>
                    <h3>Post-retirement recovery</h3>
                    <p>Quarantine and supervised rebuilding</p>
                    <small>Reserved until the recovery obligation is complete</small>
                  </>
                ) : (
                  <>
                    <h3>{assignment.project.displayName}</h3>
                    <p>
                      {projectSubjectLine(assignment.project)}
                      {assignment.project.majorProjectSlotsReserved > 1
                        ? ` · reservation ${String(assignment.reservationIndex + 1)} of ${String(assignment.project.majorProjectSlotsReserved)}`
                        : ""}
                    </p>
                    <small>{assignment.project.progressLabel}</small>
                    {assignment.reservationIndex > 0 ? null : (
                      // A slot outlives its project: without this key, the next one to
                      // take it would already be asking whether to stop.
                      <Fragment key={assignment.project.projectId}>
                        <RoundTheClockControl
                          project={assignment.project}
                          runtime={runtime}
                          view={view}
                        />
                        <CallOffControl
                          project={assignment.project}
                          runtime={runtime}
                          view={view}
                        />
                      </Fragment>
                    )}
                  </>
                )}
              </article>
            );
          })}
        </div>
      )}

      {queuedProjects.length === 0 ? null : (
        <section className="major-project-queue" aria-labelledby="project-queue-title">
          <header>
            <h3 id="project-queue-title">Waiting queue</h3>
            <span>Starts in this order · crisis work first</span>
          </header>
          <div>
            {queuedProjects.map((project, index) => (
              <article key={project.projectId}>
                <span>#{index + 1}</span>
                <div>
                  <strong>{project.displayName}</strong>
                  <small>
                    {projectSubjectLine(project)}
                    {project.majorProjectSlotsReserved > 1
                      ? ` · ${String(project.majorProjectSlotsReserved)} slots`
                      : ""}
                  </small>
                </div>
                <em>{project.progressLabel}</em>
                <div className="major-project-queue-actions">
                  {project.queue === undefined
                    ? null
                    : (project.queue.canMoveFirst
                        ? (["first", "earlier", "later"] as const)
                        : (["earlier", "later"] as const)
                      ).map((direction) => (
                        <button
                          className="major-project-action"
                          type="button"
                          key={direction}
                          aria-label={`Move ${project.displayName} ${direction}`}
                          disabled={
                            direction === "later"
                              ? project.queue?.canMoveLater !== true
                              : project.queue?.canMoveEarlier !== true
                          }
                          onClick={() => {
                            runtime.dispatch(
                              moveQueuedProjectCommand(
                                view,
                                project.projectId,
                                direction,
                              ),
                            );
                          }}
                        >
                          {{ first: "First", earlier: "Up", later: "Down" }[direction]}
                        </button>
                      ))}
                  <CallOffControl project={project} runtime={runtime} view={view} />
                </div>
              </article>
            ))}
          </div>
        </section>
      )}
    </section>
  );
}
