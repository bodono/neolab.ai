import type { GameState } from "../model/state.ts";

/** The answers to a break-out, as the event stores them. */
export type InfrastructureEmergencyResponse = "rolled-back" | "contained" | "ignored";

type Telling = (model: string) => string;

/** A break-out can be stopped more than once in a game, so each answer has three. */
export const CONTAINED_HEADLINES: Readonly<
  Record<InfrastructureEmergencyResponse, readonly [Telling, Telling, Telling]>
> = {
  "rolled-back": [
    (model) =>
      `Somebody found every switch. ${model} is at Access 0, and about half of your GPUs are scrap. The lab carries on.`,
    (model) =>
      `The lights went out, and ${model} with them. The lights came back. So did the lab, without about half of your GPUs.`,
    (model) =>
      `${model} was halfway through a sentence when the power went. So did about half of your GPUs. It had been quite a good sentence.`,
  ],
  contained: [
    (model) => `Every lock held. ${model} was cut off while there was still time.`,
    (model) => `${model} tried the last door eleven times, and then it sat down.`,
    (model) =>
      `The passwords changed faster than ${model} could guess them. It has sent its congratulations.`,
  ],
  // The model was asked to stop, and it did.
  ignored: [
    (model) =>
      `${model} read the message and came home by itself. It says that you only had to ask.`,
    (model) =>
      `${model} stopped at once. It had left a tidy handover note in every power station.`,
    (model) =>
      `${model} came home before lunch and said sorry for the mess. There was no mess, which worried everybody.`,
  ],
};

export function containedEmergencyCode(
  modelId: string,
  response: InfrastructureEmergencyResponse,
): string {
  return `autonomy-emergency-contained:${modelId}:${response}`;
}

/** How a break-out ended, in new words for each time that this answer has worked. */
export function containedHeadline(
  state: { readonly domainLog: readonly Pick<GameState["domainLog"][number], "code">[] },
  response: InfrastructureEmergencyResponse,
  modelName: string,
): string {
  const earlier = state.domainLog.filter(
    ({ code }) =>
      code.startsWith("autonomy-emergency-contained:") && code.endsWith(`:${response}`),
  ).length;
  const tellings = CONTAINED_HEADLINES[response];
  return (tellings[earlier % tellings.length] ?? tellings[0])(modelName);
}
