import type { CommandId, GameCommand, GameState, GameView } from "@neolab/sim";

/** Something that the pages offer the player this week, and what pressing it would send. */
export interface OfferedAction {
  readonly name: string;
  readonly offered: boolean;
  readonly reasons: readonly string[];
  readonly command: GameCommand;
}

/**
 * Every action that the view itself calls possible or impossible, as the command
 * its button sends. Forms that a player fills in (a training run, a GPU order)
 * are left to the page check, which presses the real buttons.
 */
export function offeredActions(
  state: Readonly<GameState>,
  view: Readonly<GameView>,
): readonly OfferedAction[] {
  const labId = state.run.playerLabId;
  const meta = {
    commandId: "check:offer" as CommandId,
    expectedTick: state.run.tick,
    issuedBy: "player" as const,
  };
  const actions: OfferedAction[] = [];
  const add = (
    name: string,
    offered: boolean,
    reasons: readonly (string | undefined)[],
    // Views carry IDs as plain text, so the command is put together from text here.
    command: Readonly<Record<string, unknown>>,
  ): void => {
    actions.push({
      name,
      offered,
      reasons: reasons.filter((reason) => reason !== undefined),
      command: { meta, labId, ...command } as unknown as GameCommand,
    });
  };

  for (const event of view.eventQueue.items) {
    for (const option of event.options) {
      add(
        `answer ${event.definitionId}/${option.optionId}`,
        option.enabled,
        option.blockers,
        {
          kind: "respond-to-decision-event",
          instanceId: event.instanceId,
          optionId: option.optionId,
        },
      );
    }
  }
  for (const facility of view.facilities.catalogue) {
    if (facility.completed || facility.building || facility.queued) continue;
    add(`build ${facility.definitionId}`, facility.available, facility.blockers, {
      kind: "start-facility-construction",
      definitionId: facility.definitionId,
    });
  }
  for (const campaign of view.fundraising.campaigns) {
    add(`raise money: ${campaign.campaign}`, campaign.available, campaign.blockers, {
      kind: "start-fundraising-campaign",
      campaign: campaign.campaign,
    });
  }
  for (const offer of view.fundraising.offers) {
    if (offer.status !== "available") continue;
    add("take a funding offer", true, [], {
      kind: "accept-funding-offer",
      offerId: offer.offerId,
    });
  }
  for (const option of view.politics.lobbyingOptions) {
    add(
      `lobby: ${option.objective}/${option.approach}`,
      option.available,
      option.blockers,
      {
        kind: "start-lobbying-project",
        objective: option.objective,
        approach: option.approach,
      },
    );
  }
  for (const candidate of view.people.market.candidates) {
    const { blockers } = candidate.listedTerms;
    add("hire a researcher", blockers.length === 0, blockers, {
      kind: "recruit-researcher",
      researcherId: candidate.researcherId,
    });
  }
  for (const researcher of view.people.roster) {
    const { blockers } = researcher.dismissal;
    add("let a researcher go", blockers.length === 0, blockers, {
      kind: "dismiss-researcher",
      researcherId: researcher.researcherId,
      confirmed: true,
    });
  }
  for (const project of view.facilities.projects) {
    if (project.cancellation !== undefined) {
      add(`cancel ${project.kind}`, true, [], {
        kind: "cancel-project",
        projectId: project.projectId,
      });
    }
    for (const [direction, possible] of [
      ["earlier", project.queue?.canMoveEarlier],
      ["later", project.queue?.canMoveLater],
      ["first", project.queue?.canMoveFirst],
    ] as const) {
      if (possible === true) {
        add(`move ${project.kind} ${direction}`, true, [], {
          kind: "move-queued-project",
          projectId: project.projectId,
          direction,
        });
      }
    }
  }
  for (const secret of view.secrets.items) {
    add("own up to a secret", secret.blocker === undefined, [secret.blocker], {
      kind: "own-up-to-secret",
      secretId: secret.id,
    });
  }
  for (const level of view.models.autonomy?.levels ?? []) {
    add(`model access ${String(level.level)}`, level.available, level.blockers, {
      kind: "set-model-autonomy",
      level: level.level,
      ...(level.confirmationPhrase === undefined
        ? {}
        : { confirmationText: level.confirmationPhrase }),
    });
  }
  for (const component of view.models.candidateProgramme.components) {
    if (component.status === "in-progress") continue;
    add(
      `great work: ${component.componentType}`,
      component.status === "available",
      component.blockers,
      { kind: "start-agi-component", componentType: component.componentType },
    );
  }
  if (view.endgame.active) {
    const { stageActions } = view.endgame;
    if (stageActions.kind === "confirmation") {
      for (const proof of stageActions.combinations) {
        add(`prove: ${proof.challengeId}`, proof.available, proof.blockers, {
          kind: "commit-capability-proof",
          challengeId: proof.challengeId,
          verifierId: proof.verifierId,
        });
      }
    }
    if (stageActions.kind === "evidence-sprint") {
      for (const response of stageActions.responses) {
        if (response.completed) continue;
        add(`safety work: ${response.id}`, response.available, response.blockers, {
          kind: "commit-candidate-safety-response",
          responseId: response.id,
        });
      }
    }
  }
  return actions;
}
