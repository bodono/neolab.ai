import type { ReactElement } from "react";

import type { MoratoriumForecastView } from "@neolab/sim/public";

function signed(value: number): string {
  if (Math.abs(value) < 0.05) return "0";
  return `${value > 0 ? "+" : "−"}${Math.abs(value).toFixed(1)}`;
}

function sourceLabel(id: string, value: number): string {
  if (id === "government-programmes") return `${String(value)} active`;
  if (id === "shared-standards-groundwork") {
    return `${String(value)} ${value === 1 ? "step" : "steps"} taken`;
  }
  if (id === "base-difficulty") return "structural";
  if (id === "talks") return "since the talks began";
  if (id === "rival-pressure") return `${String(value)} active programmes`;
  if (id === "intervention-pressure") return `${String(value)} accumulated`;
  return `${Math.round(value)}/100`;
}

/** What the player is choosing between. The sums below only say how likely it is. */
function Stakes({
  forecast: { durationWeeks, stakes },
}: {
  readonly forecast: MoratoriumForecastView;
}): ReactElement {
  const rival = stakes.nextRivalLaunch;
  const points = (value: number): string => value.toLocaleString("en-GB");
  return (
    <dl className="moratorium-stakes">
      <div>
        <dt>If it works</dt>
        <dd>
          Everybody stops, and the game ends with The Long Pause. It is worth{" "}
          {points(stakes.pausePoints)} points before difficulty. The best launch is worth{" "}
          {points(stakes.bestEndingPoints)}.
        </dd>
      </div>
      <div>
        <dt>If it fails</dt>
        <dd>
          {String(durationWeeks)} weeks are gone, government trust falls by{" "}
          {String(stakes.failureTrust)}, attention rises by{" "}
          {String(stakes.failureAttention)}, and the race goes on.
        </dd>
      </div>
      <div className={rival?.mayBeatTheTalks === true ? "urgent" : undefined}>
        <dt>While you talk</dt>
        <dd>
          {rival === undefined
            ? "Nobody else is preparing a launch yet, as far as you know."
            : `${rival.labName} could launch in ${rival.estimateLabel}. ${
                rival.mayBeatTheTalks
                  ? "That may be before the talks end."
                  : "The talks should end first."
              }`}
          {stakes.trainingWaits ? " Your own largest training runs wait too." : ""}
        </dd>
      </div>
    </dl>
  );
}

export function MoratoriumForecast({
  forecast,
  compact = false,
}: {
  readonly forecast: MoratoriumForecastView;
  readonly compact?: boolean;
}): ReactElement {
  const support = forecast.positiveFactors.reduce(
    (sum, factor) => sum + factor.contribution,
    0,
  );
  return (
    <section className={`moratorium-forecast${compact ? " compact" : ""}`}>
      <header>
        <div>
          <span>ESTIMATED CHANCE OF A BINDING PAUSE</span>
          <strong>{forecast.probabilityPercent}%</strong>
        </div>
        <div>
          <span>DIPLOMATIC CAMPAIGN</span>
          <strong>{forecast.durationWeeks} weeks</strong>
        </div>
      </header>

      <Stakes forecast={forecast} />

      <details open={!compact}>
        <summary>What the estimate is made of</summary>
        <div className="moratorium-forecast-columns">
          <section>
            <h4>Support for the pause · {forecast.strength.toFixed(1)}</h4>
            <dl>
              {forecast.positiveFactors.map((factor) => (
                <div key={factor.id}>
                  <dt>
                    {factor.label}
                    <small>
                      {sourceLabel(factor.id, factor.sourceValue)}
                      {factor.note === undefined ? "" : ` · ${factor.note}`}
                    </small>
                  </dt>
                  <dd>{signed(factor.contribution)}</dd>
                </div>
              ))}
            </dl>
            {support < forecast.strength + 0.05 ? null : (
              <p className="moratorium-forecast-note">
                Together that is {support.toFixed(1)}, but support counts only up to{" "}
                {forecast.strength.toFixed(0)}.
              </p>
            )}
          </section>

          <section>
            <h4>Resistance to the pause · {forecast.difficulty.toFixed(1)}</h4>
            <dl>
              {forecast.pressureFactors.map((factor) => (
                <div key={factor.id}>
                  <dt>
                    {factor.label}
                    <small>{sourceLabel(factor.id, factor.sourceValue)}</small>
                  </dt>
                  <dd>{signed(-factor.contribution)}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>

        {forecast.rivals.some((rival) => rival.readinessPercent > 0) ? (
          <div className="moratorium-rival-pressure">
            <span>RIVAL RACE PRESSURE</span>
            {forecast.rivals
              .filter((rival) => rival.readinessPercent > 0)
              .map((rival) => (
                <article key={rival.labId}>
                  <div>
                    <strong>{rival.labName}</strong>
                    <small>
                      {rival.candidateActive
                        ? "Candidate process active"
                        : `${String(rival.completedWorks)}/4 works complete${rival.buildingWorks > 0 ? ` · ${String(rival.buildingWorks)} building` : ""}`}
                    </small>
                  </div>
                  <div>
                    <strong>{rival.readinessPercent}% ready</strong>
                    <small>
                      {rival.confidence} confidence · −{rival.contribution.toFixed(1)}{" "}
                      pressure
                    </small>
                  </div>
                </article>
              ))}
          </div>
        ) : null}
      </details>

      <p className="moratorium-forecast-note">
        An estimate, not a guarantee. Rival readiness is recalculated after the campaign
        while world clocks continue.
      </p>
    </section>
  );
}
