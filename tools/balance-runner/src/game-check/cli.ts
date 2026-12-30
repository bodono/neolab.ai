import { fork } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { loadCompiledContent } from "@neolab/content";
import { contentId } from "@neolab/content-schema";
import { seed128 } from "@neolab/sim";

import { createPolicy, EXPERT_POLICY } from "../policies.ts";
import { CORE_STRATEGY_POLICY_IDS, type SimulationPolicy } from "../types.ts";
import { playCheckedGame, RESTLESS_POLICY } from "./play.ts";
import { PositionKeeper, writePositionsIndex, type Position } from "./positions.ts";
import type { Finding } from "./rules.ts";

/**
 * Plays many games and looks at every week of each for things that must never
 * happen: `pnpm check:games -- --games 200`. See "The checker" in README.md.
 */

interface GameReport {
  readonly name: string;
  readonly weeks: number;
  readonly endingId: string | undefined;
  readonly seconds: number;
  readonly findings: readonly Finding[];
  readonly positions: readonly Position[];
}

interface Order {
  readonly game: number;
  readonly positionsDirectory?: string;
}

function textArgument(flag: string): string | undefined {
  const index = process.argv.lastIndexOf(flag);
  return index < 0 ? undefined : process.argv[index + 1];
}

function numberArgument(flag: string, fallback: number): number {
  const index = process.argv.lastIndexOf(flag);
  const value = index < 0 ? fallback : Number(process.argv[index + 1]);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${flag} must be a positive whole number`);
  }
  return value;
}

/** Most games have a restless player: it sees the most of the game. */
const PLAYERS: readonly (readonly [string, SimulationPolicy])[] = [
  ["restless", RESTLESS_POLICY],
  ["expert", EXPERT_POLICY],
  ["restless", RESTLESS_POLICY],
  ["core", EXPERT_POLICY],
];

function playNumber({ game, positionsDirectory }: Order): GameReport {
  const content = loadCompiledContent();
  const pick = (from: object, by: number): string => {
    const ids = Object.keys(from).sort();
    return ids[by % ids.length] ?? "";
  };
  const [kind, regular] = PLAYERS[game % PLAYERS.length] ?? ["expert", EXPERT_POLICY];
  const core =
    CORE_STRATEGY_POLICY_IDS[
      Math.floor(game / PLAYERS.length) % CORE_STRATEGY_POLICY_IDS.length
    ];
  const policy =
    kind === "core" && core !== undefined && core !== "expert"
      ? createPolicy(core)
      : regular;
  const difficultyId = pick(content.difficulties, Math.floor(game / 3));
  const leaderId = pick(content.leaders, game);
  // One game in four starts in the garage, as a new player's first game does.
  const guided = game % 8 === 1 || game % 8 === 2;
  const name = [
    `game ${String(game)}`,
    kind === "core" ? policy.id : kind,
    difficultyId.replace("base:difficulty.", ""),
    leaderId.replace("base:leader.", ""),
    ...(guided ? ["guided"] : []),
  ].join(", ");
  const keeper =
    positionsDirectory === undefined
      ? undefined
      : new PositionKeeper(positionsDirectory, name);
  const started = performance.now();
  const played = playCheckedGame(
    {
      seed: seed128(game.toString(16).padStart(32, "0")),
      difficultyId: contentId(difficultyId),
      leaderId: contentId(leaderId),
      mandateId: contentId(pick(content.mandates, Math.floor(game / 5))),
      ...(guided ? { opening: "guided" as const } : {}),
    },
    policy,
    content,
    1_300,
    (state, view) => keeper?.look(state, view),
  );
  return {
    name,
    weeks: played.weeks,
    endingId: played.endingId,
    seconds: Math.round((performance.now() - started) / 1000),
    findings: played.findings,
    positions: keeper?.positions ?? [],
  };
}

async function playAll(
  games: readonly number[],
  jobs: number,
  positionsDirectory: string | undefined,
): Promise<GameReport[]> {
  const waiting = [...games];
  const reports: GameReport[] = [];
  const worker = (): Promise<void> =>
    new Promise((done, failed) => {
      const child = fork(fileURLToPath(import.meta.url), ["--worker"]);
      let playing: number | undefined;
      const next = (): void => {
        playing = waiting.shift();
        if (playing === undefined) child.disconnect();
        else {
          child.send({
            game: playing,
            ...(positionsDirectory === undefined ? {} : { positionsDirectory }),
          } satisfies Order);
        }
      };
      child.on("message", (report: GameReport) => {
        reports.push(report);
        process.stdout.write(
          `${report.name}: ${String(report.weeks)} weeks, ${report.endingId ?? "still playing"}, ${String(report.findings.length)} findings, ${String(report.seconds)} s\n`,
        );
        next();
      });
      child.on("error", failed);
      child.on("exit", (code) => {
        if (code === 0) done();
        else failed(new Error(`Game ${String(playing)} stopped the checker`));
      });
      next();
    });
  await Promise.all(Array.from({ length: Math.min(jobs, games.length) }, worker));
  return reports.sort((left, right) => left.name.localeCompare(right.name));
}

if (process.argv.includes("--worker")) {
  process.on("message", (order: Order) => {
    let report: GameReport;
    try {
      report = playNumber(order);
    } catch (error) {
      report = {
        name: `game ${String(order.game)}`,
        weeks: 0,
        endingId: undefined,
        seconds: 0,
        findings: [
          {
            rule: "crash",
            detail: error instanceof Error ? error.message.slice(0, 300) : String(error),
            week: 0,
            example: error instanceof Error ? (error.stack ?? "") : "",
          },
        ],
        positions: [],
      };
    }
    process.send?.(report);
  });
} else {
  const count = numberArgument("--games", 8);
  const first = numberArgument("--first", 1);
  const jobs = numberArgument("--jobs", Math.max(1, availableParallelism() - 1));
  const output = resolve(
    process.cwd(),
    textArgument("--output") ?? "artifacts/game-check/report.json",
  );
  const positions = textArgument("--positions");
  const positionsDirectory =
    positions === undefined ? undefined : resolve(process.cwd(), positions);
  const reports = await playAll(
    Array.from({ length: count }, (_, index) => first + index),
    jobs,
    positionsDirectory,
  );
  if (positionsDirectory !== undefined) {
    const chosen = writePositionsIndex(
      positionsDirectory,
      reports.flatMap((report) => report.positions),
      numberArgument("--most-positions", 24),
    );
    process.stdout.write(
      `${String(chosen.length)} moments kept -> ${positionsDirectory}\n`,
    );
  }
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, `${JSON.stringify(reports, null, 2)}\n`);

  // The same mistake in twenty games is one mistake.
  const mistakes = new Map<string, { finding: Finding; games: string[] }>();
  for (const report of reports) {
    for (const finding of report.findings) {
      const key = `${finding.rule}|${finding.detail}`;
      const known = mistakes.get(key) ?? { finding, games: [] };
      known.games.push(`${report.name}, week ${String(finding.week)}`);
      mistakes.set(key, known);
    }
  }
  const weeks = reports.reduce((sum, report) => sum + report.weeks, 0);
  process.stdout.write(
    `\n${String(reports.length)} games, ${String(weeks)} weeks, ${String(mistakes.size)} mistakes -> ${output}\n`,
  );
  for (const { finding, games } of mistakes.values()) {
    process.stdout.write(
      `\n[${finding.rule}] ${finding.detail}\n  ${finding.example.slice(0, 300)}\n  in ${String(games.length)} of ${String(reports.length)} games, first: ${games[0] ?? ""}\n`,
    );
  }
  if (mistakes.size > 0) process.exitCode = 1;
}
