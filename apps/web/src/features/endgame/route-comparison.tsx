import type { ReactElement } from "react";

import type { ControlRiskEstimate, LaunchHopes } from "@neolab/sim/public";

import { controlRiskText } from "./control-risk.tsx";

export interface ComparedRoute {
  readonly id: string;
  readonly displayName: string;
  readonly rolloutWeeks: number;
  readonly controlRisk: ControlRiskEstimate;
  readonly hopes: LaunchHopes;
  readonly bestEnding: { readonly name: string; readonly full: boolean };
  readonly available: boolean;
}

type Tone = "good" | "bad" | "unknown";

const RISK_TONES = { low: "good", medium: "unknown", severe: "bad" } as const;

function hopeTone(hope: string): Tone {
  if (/unlikely/i.test(hope)) return "bad";
  return /^(yes|(very )?likely$)/i.test(hope) ? "good" : "unknown";
}

export function routeCardId(routeId: string): string {
  return `launch-route-${routeId}`;
}

/** Every route on one screen. On a phone the five cards are eight screens long. */
export function RouteComparison({
  routes,
  onRead,
}: {
  readonly routes: readonly ComparedRoute[];
  readonly onRead: (routeId: string) => void;
}): ReactElement {
  return (
    <table className="route-comparison" aria-label="The routes side by side">
      <thead>
        <tr>
          <th scope="col">Route</th>
          <th scope="col">Takes</th>
          <th scope="col">Can we stop it?</th>
          <th scope="col">Allowed?</th>
          <th scope="col">Works with us?</th>
          <th scope="col">Does good?</th>
          <th scope="col">The best it can end</th>
        </tr>
      </thead>
      <tbody>
        {routes.map((route) => {
          const cells: readonly (readonly [string, string, Tone?])[] = [
            ["Takes", `${String(route.rolloutWeeks)} weeks`],
            [
              "Can we stop it?",
              controlRiskText(route.controlRisk),
              RISK_TONES[route.controlRisk.highest],
            ],
            ["Allowed?", route.hopes.permission, hopeTone(route.hopes.permission)],
            [
              "Works with us?",
              route.hopes.cooperation,
              hopeTone(route.hopes.cooperation),
            ],
            ["Does good?", route.hopes.benefit, hopeTone(route.hopes.benefit)],
            [
              "The best it can end",
              route.bestEnding.full
                ? `${route.bestEnding.name}, a full victory`
                : route.bestEnding.name,
            ],
          ];
          return (
            <tr key={route.id}>
              <th scope="row">
                <button
                  type="button"
                  aria-label={`Read about ${route.displayName}`}
                  onClick={() => onRead(route.id)}
                >
                  {route.displayName}
                </button>
                {route.available ? null : <small>Closed for now</small>}
              </th>
              {cells.map(([label, text, tone]) => (
                <td key={label} data-label={label} data-tone={tone}>
                  {text}
                </td>
              ))}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
