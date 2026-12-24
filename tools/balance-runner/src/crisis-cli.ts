// The endgame, many times over, on every difficulty.
//
//   node src/crisis-cli.ts [--seeds 5] [--rolls 3] [--weeks 160]
//                          [--difficulties fellowship,standard,frontier,unhinged-scaling]
//                          [--opening classic|guided] [--max-ticks 1500] [--jobs 3]
//                          [--output artifacts/balance/crisis] [--fresh]
//
// The expert plays each game once, up to the week its first candidate waits for
// nomination, and that position is kept in `<output>/starts`. Then it plays the
// endgame from there `--rolls` times: once on the game's own dice, the rest on fresh
// ones. Kept positions are reused by later runs, so a change to the endgame can be
// measured from the same starting points; `--fresh` plays them again, which a change
// to the earlier game needs. `--weeks` is how long each endgame may run.
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Worker } from "node:worker_threads";

import { loadCompiledContent } from "@neolab/content";
import { contentId } from "@neolab/content-schema";
import { seed128 } from "@neolab/sim";

import {
  crisisTable,
  summariseCrises,
  type CrisisPlay,
  type CrisisSetup,
  type CrisisStartSummary,
} from "./crisis-check.ts";
import type { CrisisJob, CrisisJobResult } from "./crisis-worker.ts";
import { BALANCE_OPENINGS, type BalanceOpening } from "./types.ts";

const args = process.argv.slice(2);
const read = (flag: string): string | undefined => {
  const index = args.lastIndexOf(flag);
  return index < 0 ? undefined : args[index + 1];
};
const count = (flag: string, fallback: number): number => {
  const value = Number(read(flag) ?? fallback);
  if (!Number.isInteger(value) || value < 1)
    throw new Error(`${flag} must be a positive integer`);
  return value;
};

const seeds = count("--seeds", 5);
const rolls = count("--rolls", 3);
const maxWeeks = count("--weeks", 160);
const maxTicks = count("--max-ticks", 1500);
const jobs = count("--jobs", 3);
const opening = (read("--opening") ?? "classic") as BalanceOpening;
if (!BALANCE_OPENINGS.includes(opening)) {
  throw new Error(`--opening must be ${BALANCE_OPENINGS.join(" or ")}`);
}
const output = resolve(process.cwd(), read("--output") ?? "artifacts/balance/crisis");
const startsDirectory = join(output, "starts");
const content = loadCompiledContent();
const difficulties = (
  read("--difficulties") ?? "fellowship,standard,frontier,unhinged-scaling"
).split(",");
for (const slug of difficulties) {
  if (content.difficulties[contentId(`base:difficulty.${slug}`)] === undefined)
    throw new Error(`--difficulties: unknown difficulty ${slug}`);
}

/** Runs jobs on a few workers at once, results in the order the jobs were given. */
async function runJobs(
  queue: readonly CrisisJob[],
  report: (result: CrisisJobResult, finished: number) => void,
): Promise<CrisisJobResult[]> {
  const results: CrisisJobResult[] = [];
  let next = 0;
  let finished = 0;
  const work = () =>
    new Promise<void>((done, fail) => {
      const worker = new Worker(new URL("./crisis-worker.ts", import.meta.url));
      let current = -1;
      const take = () => {
        const job = queue[next];
        if (job === undefined) {
          void worker.terminate().then(() => {
            done();
          });
          return;
        }
        current = next;
        next += 1;
        worker.postMessage(job);
      };
      worker.on("error", fail);
      worker.on("message", (result: CrisisJobResult) => {
        results[current] = result;
        finished += 1;
        report(result, finished);
        take();
      });
      take();
    });
  await Promise.all(Array.from({ length: Math.min(jobs, queue.length) }, work));
  return results;
}

mkdirSync(startsDirectory, { recursive: true });
const setups: CrisisSetup[] = difficulties.flatMap((slug) =>
  Array.from({ length: seeds }, (_, index) => ({
    seed: seed128((index + 1).toString(16).padStart(32, "0")),
    difficultyId: contentId(`base:difficulty.${slug}`),
    leaderId: contentId("base:leader.thomas-hassabi"),
    mandateId: contentId("base:mandate.build-it-right"),
    opening,
  })),
);
const name = (id: string) => id.split(".").pop() ?? id;
const startResults = await runJobs(
  setups.map((setup) => ({
    kind: "start",
    setup,
    maxTicks,
    fresh: args.includes("--fresh"),
    path: join(
      startsDirectory,
      `${opening}-${name(setup.difficultyId)}-${String(Number(`0x${setup.seed}`))}.json.gz`,
    ),
  })),
  (result, finished) => {
    if (result.kind !== "start") return;
    const { start } = result;
    process.stdout.write(
      `start ${String(finished)}/${String(setups.length)} ${name(start.difficultyId)} ` +
        `seed ${String(Number(`0x${start.seed}`))}: ` +
        (start.reachedCandidate
          ? `candidate in week ${String(start.tick)}`
          : `none (${name(start.endingId)}, week ${String(start.tick)})`) +
        `${result.reused ? " (kept)" : ""}\n`,
    );
  },
);
const starts: CrisisStartSummary[] = [];
const playJobs: CrisisJob[] = [];
for (const result of startResults) {
  if (result.kind !== "start") continue;
  starts.push(result.start);
  if (!result.start.reachedCandidate) continue;
  for (let roll = 0; roll < rolls; roll += 1) {
    playJobs.push({ kind: "play", path: result.path, roll, maxWeeks });
  }
}
const plays: CrisisPlay[] = (
  await runJobs(playJobs, (result, finished) => {
    if (result.kind !== "play") return;
    const { play } = result;
    process.stdout.write(
      `endgame ${String(finished)}/${String(playJobs.length)} ${name(play.difficultyId)} ` +
        `seed ${String(Number(`0x${play.seed}`))} roll ${String(play.roll)}: ` +
        `${play.result} (${name(play.endingId)}) after ${String(play.weeks)} weeks, ` +
        `attempts: ${play.attempts.join(", ")}${play.stalled ? ", STALLED" : ""}\n`,
    );
  })
).flatMap((result) => (result.kind === "play" ? [result.play] : []));

const summary = summariseCrises(starts, plays);
writeFileSync(
  join(output, "crisis.json"),
  `${JSON.stringify({ opening, seeds, rolls, maxWeeks, contentHash: content.manifest.bundleHash, summary, starts, plays }, null, 2)}\n`,
);
process.stdout.write(`\n${crisisTable(summary)}\n\n-> ${join(output, "crisis.json")}\n`);
