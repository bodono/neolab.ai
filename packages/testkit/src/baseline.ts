import type { CompiledContent, ContentId } from "@neolab/content-schema";
import {
  addBaselineModelsForTest,
  createTransaction,
  instantiateEvent,
  tick,
  type GameState,
} from "@neolab/sim";

/**
 * Opt-in post-training fixture for cross-package integration tests. It lives
 * apart from the scenario builders because they read content from disk, which
 * browser component tests cannot do.
 */
export function withBaselineModels(
  state: Readonly<GameState>,
  content: CompiledContent,
): GameState {
  return addBaselineModelsForTest(state, content);
}

/** Two stars work here, and each leads one of the first two capability fields. */
export function withTwoLeads(state: Readonly<GameState>): GameState {
  const lab = state.labs[state.run.playerLabId];
  if (lab === undefined) throw new Error("The new game has no lab");
  const stars = Object.values(state.researchers).slice(0, 2);
  const fields = Object.keys(lab.research.domains).sort();
  return {
    ...state,
    labs: {
      ...state.labs,
      [lab.id]: {
        ...lab,
        roster: {
          ...lab.roster,
          researcherIds: [...lab.roster.researcherIds, ...stars.map(({ id }) => id)],
        },
      },
    },
    researchers: {
      ...state.researchers,
      ...Object.fromEntries(
        stars.map((star, index) => [
          star.id,
          {
            ...star,
            status: "employed" as const,
            employerLabId: lab.id,
            employedAt: state.run.tick,
            assignment: {
              kind: "capability-program" as const,
              targetId: fields[index] as ContentId,
              role: "lead" as const,
              assignedAt: state.run.tick,
            },
          },
        ]),
      ),
    },
  };
}

/** An ordinary decision has just come up, and waits for its answer. */
export function withOpenDecision(
  state: Readonly<GameState>,
  content: CompiledContent,
  definitionId: string,
): GameState {
  const tx = createTransaction(state);
  instantiateEvent(tx, content, definitionId as ContentId, { source: "opportunity" });
  return tx.commit({ description: `Open ${definitionId}` }).state;
}

/** A rival has just approached a star of the lab, in the week of a new GPU's launch. */
export function withApproachAndNewGpu(
  state: Readonly<GameState>,
  content: CompiledContent,
): { readonly state: GameState; readonly star: string } {
  const [rivalLabId] = Object.keys(state.world.rivals);
  const [star] = Object.values(state.researchers);
  const lab = state.labs[state.run.playerLabId];
  if (rivalLabId === undefined || star === undefined || lab === undefined) {
    throw new Error("The new game has no rival, no researcher or no lab");
  }
  const poachingId = "run:people:test:0001";
  return {
    star: content.researchers.definitions[star.definitionId]?.displayName ?? star.id,
    state: {
      ...state,
      labs: {
        ...state.labs,
        [lab.id]: {
          ...lab,
          roster: {
            ...lab.roster,
            researcherIds: [...lab.roster.researcherIds, star.id],
          },
        },
      },
      researchers: {
        ...state.researchers,
        [star.id]: {
          ...star,
          status: "employed",
          employerLabId: lab.id,
          poaching: {
            id: poachingId,
            rivalLabId,
            stage: "rumour",
            signalledAt: state.run.tick,
            counterofferAt: tick(state.run.tick + 2),
            resolvesAt: tick(state.run.tick + 4),
            rivalOfferStrength: 40,
            playerRetentionStrength: 0,
          },
        },
      },
      presentationQueue: [
        {
          key: `researcher-poaching:${poachingId}`,
          kind: "researcher-poaching",
          attention: "modal",
          researcherId: star.id,
          poachingId,
          rivalLabId,
          createdAt: state.run.tick,
        },
      ],
      domainLog: [
        ...state.domainLog,
        {
          tick: state.run.tick,
          code: `gpu-generation:${state.world.currentGpuGenerationId}`,
        },
      ],
    },
  };
}
