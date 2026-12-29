import type { ReactElement } from "react";

import type { GameView } from "@neolab/sim/public";

import { formatCapabilityScore } from "../models/capability-format.ts";
import { lineageFindingTitle } from "./candidate-nomination-confirmation.tsx";

type ActiveEndgame = Extract<GameView["endgame"], { readonly active: true }>;
type Option = Extract<
  ActiveEndgame["stageActions"],
  { readonly kind: "candidate-activation" }
>["options"][number];

interface Cell {
  readonly text: string;
  readonly tone?: "good" | "bad" | "unknown";
}

const TONES = {
  reassuring: "good",
  concerning: "bad",
  uncertain: "unknown",
  unknown: "unknown",
} as const;

const READINGS = {
  reassuring: "Looks good",
  concerning: "Looks bad",
  uncertain: "Unclear",
  unknown: "Never tested",
} as const;

function score(value: number | undefined): Cell {
  return value === undefined
    ? { text: "Not measured", tone: "unknown" }
    : { text: formatCapabilityScore(value) };
}

/** "31–38", or just "30" when both ends are the same number on the page. */
function readingRange(minimum: number, maximum: number): string {
  const [low, high] = [String(Math.round(minimum)), String(Math.round(maximum))];
  return low === high ? low : `${low}–${high}`;
}

function real(option: Option): Cell {
  if (option.lineageFinding !== undefined) {
    return { text: lineageFindingTitle(option.lineageFinding) };
  }
  if (option.genuineChance !== undefined) return { text: option.genuineChance.label };
  return option.capabilityDerivedPrior === undefined
    ? { text: "Not known", tone: "unknown" }
    : { text: `${String(option.capabilityDerivedPrior.percent)}%` };
}

function trait(option: Option, id: string): Cell {
  const finding = option.safetyDossier.findings.find((entry) => entry.id === id);
  const assessment = finding?.assessment ?? "unknown";
  const range =
    finding?.minimum === undefined || finding.maximum === undefined
      ? ""
      : ` · ${readingRange(finding.minimum, finding.maximum)}`;
  return { text: `${READINGS[assessment]}${range}`, tone: TONES[assessment] };
}

function warnings({ safetyDossier }: Option): Cell {
  const {
    unresolvedAnomalyCount: open,
    dismissedAnomalyCount: dismissed,
    repairedAnomalyCount: repaired,
  } = safetyDossier;
  const parts = [
    ...(open === 0 ? [] : [`${String(open)} open`]),
    ...(dismissed === 0 ? [] : [`${String(dismissed)} dismissed`]),
    ...(repaired === 0 ? [] : [`${String(repaired)} real, now repaired`]),
  ];
  return parts.length === 0 ? { text: "None" } : { text: parts.join(", "), tone: "bad" };
}

/** What the lab has watched it do, which no test result can talk away. */
function deeds({ safetyDossier }: Option): Cell {
  return safetyDossier.caught.length === 0
    ? { text: "Nothing bad so far" }
    : { text: safetyDossier.caught.join(" "), tone: "bad" };
}

/** Two or more candidates on one page, so that choosing does not mean scrolling. */
export function CandidateComparison({
  options,
  onNominate,
}: {
  readonly options: readonly Option[];
  readonly onNominate: (modelId: string) => void;
}): ReactElement {
  const traits = options[0]?.safetyDossier.findings ?? [];
  const rows: readonly {
    readonly label: string;
    readonly read: (option: Option) => Cell;
  }[] = [
    { label: "Is it real?", read: real },
    { label: "Capability", read: (option) => score(option.measuredFrontierCapability) },
    { label: "Weakest skill", read: (option) => score(option.measuredCapabilityFloor) },
    ...traits.map(({ id, label }) => ({
      label,
      read: (option: Option) => trait(option, id),
    })),
    { label: "Warnings", read: warnings },
    { label: "Seen doing", read: deeds },
    {
      label: "Safety tests",
      read: ({ safetyDossier }) => ({
        text: `${String(safetyDossier.safetyReportCount)}, ${String(safetyDossier.independentReportCount)} independent`,
        ...(safetyDossier.safetyReportCount === 0 ? { tone: "unknown" as const } : {}),
      }),
    },
  ];
  return (
    <div
      className="candidate-comparison"
      role="region"
      aria-label="Your candidates side by side"
      tabIndex={0}
    >
      <table>
        <thead>
          <tr>
            <th scope="col">
              <span className="sr-only">What the lab knows</span>
            </th>
            {options.map((option) => (
              <th scope="col" key={option.modelId}>
                {option.displayName}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ label, read }) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              {options.map((option) => {
                const { text, tone } = read(option);
                return (
                  <td key={option.modelId} data-tone={tone}>
                    {text}
                  </td>
                );
              })}
            </tr>
          ))}
          <tr>
            <th scope="row">
              <span className="sr-only">Nominate</span>
            </th>
            {options.map((option) => (
              <td key={option.modelId}>
                <button type="button" onClick={() => onNominate(option.modelId)}>
                  Nominate {option.displayName}
                </button>
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}
