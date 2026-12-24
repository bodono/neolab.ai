// One worker of the endgame check (see crisis-cli.ts): plays the jobs it is sent.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
import { parentPort } from "node:worker_threads";

import { loadCompiledContent } from "@neolab/content";
import { migrateSaveState, type GameState } from "@neolab/sim";

import {
  playCrisis,
  playToFirstCandidate,
  summariseStart,
  type CrisisPlay,
  type CrisisSetup,
  type CrisisStart,
  type CrisisStartSummary,
} from "./crisis-check.ts";
import { EXPERT_POLICY } from "./policies.ts";

export type CrisisJob =
  | {
      readonly kind: "start";
      readonly setup: CrisisSetup;
      readonly path: string;
      readonly maxTicks: number;
      /** Play the game again even when its start is already on disk. */
      readonly fresh: boolean;
    }
  | {
      readonly kind: "play";
      readonly path: string;
      readonly roll: number;
      readonly maxWeeks: number;
    };

export type CrisisJobResult =
  | {
      readonly kind: "start";
      readonly start: CrisisStartSummary;
      readonly path: string;
      readonly reused: boolean;
    }
  | { readonly kind: "play"; readonly play: CrisisPlay };

const content = loadCompiledContent();

function readStart(path: string): CrisisStart {
  const saved = JSON.parse(
    gunzipSync(readFileSync(path)).toString("utf8"),
  ) as CrisisStart;
  return { ...saved, state: migrateSaveState(saved.state).state as GameState };
}

function run(job: CrisisJob): CrisisJobResult {
  if (job.kind === "play") {
    const start = readStart(job.path);
    return {
      kind: "play",
      play: playCrisis(start, job.roll, content, EXPERT_POLICY, job.maxWeeks),
    };
  }
  const reused = !job.fresh && existsSync(job.path);
  const start = reused
    ? readStart(job.path)
    : playToFirstCandidate(job.setup, content, EXPERT_POLICY, job.maxTicks);
  if (!reused) writeFileSync(job.path, gzipSync(JSON.stringify(start)));
  return { kind: "start", start: summariseStart(start, content), path: job.path, reused };
}

parentPort?.on("message", (job: CrisisJob) => {
  parentPort?.postMessage(run(job));
});
