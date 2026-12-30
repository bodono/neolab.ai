import type { PresentationQueueItemView } from "@neolab/sim/public";

/** Why they chose to go, and how many had gone for the same reason before. */
export type ResearcherDepartureCauseView = NonNullable<
  Extract<PresentationQueueItemView, { readonly kind: "researcher-departure" }>["cause"]
>;

/** Each says what happened, and what would have kept them. The lines take turns. */
const CAUSES: Readonly<
  Record<ResearcherDepartureCauseView["kind"], readonly [string, ...string[]]>
> = {
  incident: [
    "They resigned over the accident. They have worked on safety for years, and would like to work where it wins more arguments. Safety Culture above 55 makes this rare.",
    "They resigned over the accident. Their letter was kind, short and mostly about the accident. Safety Culture above 55 makes this rare.",
    "They resigned over the accident. They left the lab a reading list, in order of urgency. Safety Culture above 55 makes this rare.",
    "They resigned over the accident. They had written the report on the last one, and said that they didn't want to write a series.",
    "They resigned over the accident. They said it quietly, on a Friday, and everybody heard.",
    "They resigned over the accident. They would like the lab to do well, and to do it more slowly.",
    "They resigned over the accident. Their checklist is still on the wall, and somebody has started to use it.",
    "They resigned over the accident. They left a phone number, and said to ring before the next one and not after it.",
  ],
  "wished-well": ["You wished them well, and they wished you the same."],
  "broken-word": [
    "They left because the lab broke its word to them, and they had been counting on it.",
  ],
  housing: [
    "They left because the lab never found room for them. They had been working in the corridor. A star with no room says so on their card.",
  ],
  burnout: [
    "They left because they were worn out, and wanted to find out what a weekend is. A heavy workload shows on a star's card.",
  ],
  loyalty: [
    "They left because they no longer felt that this was their lab. Loyalty that low gives no warning.",
  ],
  morale: [
    "They left because they were unhappy here, and had been for some time. With so little loyalty left, they gave no warning.",
  ],
};

export type ResearcherDepartureReason =
  "voluntary" | "poached" | "dismissed" | "ultimatum-expired";

const DEPARTURE_REASON_PATTERN = /\((voluntary|poached|dismissed|ultimatum-expired)\)/;
const DEPARTURE_NAME_PATTERN = /^(.+?) (?:left the lab|departed) \(/;

export function parseResearcherDepartureName(summary: string): string | undefined {
  const name = DEPARTURE_NAME_PATTERN.exec(summary)?.[1]?.trim();
  return name === undefined || name.includes(":") ? undefined : name;
}

export function parseResearcherDepartureReason(
  summary: string,
): ResearcherDepartureReason | undefined {
  return DEPARTURE_REASON_PATTERN.exec(summary)?.[1] as
    ResearcherDepartureReason | undefined;
}

export function unacknowledgedCurrentDepartureKey(
  entry: { readonly tick: number; readonly summary: string } | undefined,
  currentTick: number,
  pauseActive: boolean,
  acknowledgedKeys: ReadonlySet<string>,
): string | undefined {
  if (!pauseActive || entry?.tick !== currentTick) return undefined;
  const key = `${String(entry.tick)}:${entry.summary}`;
  return acknowledgedKeys.has(key) ? undefined : key;
}

export function describeResearcherDeparture(
  reason: ResearcherDepartureReason | undefined,
  cause?: ResearcherDepartureCauseView,
): string {
  if (cause !== undefined) {
    const lines = CAUSES[cause.kind];
    return lines[Math.max(0, cause.before) % lines.length] ?? lines[0];
  }
  switch (reason) {
    case "poached":
      return "They accepted an offer from a rival lab.";
    case "dismissed":
      return "The lab ended their appointment.";
    case "ultimatum-expired":
      return "They left after their ultimatum expired without a resolution.";
    case "voluntary":
      return "They chose to leave the lab.";
    case undefined:
      return "Their departure has been recorded in the Lab feed.";
  }
}
