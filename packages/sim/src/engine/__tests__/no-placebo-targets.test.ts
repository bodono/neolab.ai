import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  GRANT_TARGET_LIST,
  MODIFIER_TARGET_LIST,
  STARTING_TARGET_LIST,
} from "@neolab/content-schema";

import { COALITION_MECHANIC_ENABLED } from "../../coalition/coalition.ts";
import {
  CONSUMED_TARGET_LITERALS,
  CONTENT_ROUTED_TARGETS,
  isConsumedTarget,
  isFlavourUnlockTarget,
  isKnownPlaceboTarget,
} from "../consumed-targets.ts";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..", "..", "..", "..", "..");
const simSrc = join(repoRoot, "packages", "sim", "src");
const contentDir = join(repoRoot, "content");

function collectFiles(root: string, extension: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "__tests__" || entry.name === "node_modules") continue;
      results.push(...collectFiles(path, extension));
    } else if (entry.name.endsWith(extension)) {
      results.push(path);
    }
  }
  return results;
}

const simSource = collectFiles(simSrc, ".ts")
  .map((file) => readFileSync(file, "utf8"))
  .join("\n");

const contentTargets = new Set<string>();
// Copy catalogues are prose; "not a target: read it" is not an effect target.
for (const file of collectFiles(contentDir, ".yaml").filter(
  (path) => !path.startsWith(join(contentDir, "copy")),
)) {
  const text = readFileSync(file, "utf8");
  for (const line of text.split("\n")) {
    if (line.includes("check: {")) continue;
    const match = /target: ([A-Za-z0-9.\-:]+)/.exec(line);
    if (match?.[1] !== undefined) contentTargets.add(match[1]);
  }
}

const STARTING_AND_GRANTS = new Set<string>([
  ...STARTING_TARGET_LIST,
  ...GRANT_TARGET_LIST,
]);

describe("no-placebo target invariant", () => {
  it("finds sim source and authored content", () => {
    expect(simSource.length).toBeGreaterThan(100_000);
    expect(contentTargets.size).toBeGreaterThan(100);
  });

  it("every consumed literal really appears in sim source", () => {
    const missing = CONSUMED_TARGET_LITERALS.filter(
      (target) => !simSource.includes(`"${target}"`),
    );
    expect(missing).toEqual([]);
  });

  it("content-routed targets exist in authored content instead", () => {
    const missing = CONTENT_ROUTED_TARGETS.filter(
      (target) => !contentTargets.has(target),
    );
    expect(missing).toEqual([]);
  });

  it("offers no discount on actions the player cannot take", () => {
    // The interface offers no lobbying, and coalitions are switched off, so a
    // cheaper lobby would be a reward that never pays.
    expect(COALITION_MECHANIC_ENABLED).toBe(false);
    expect(
      [...contentTargets].filter((target) => target.startsWith("action.tag.")),
    ).toEqual([]);
  });

  it("every registry entry is consumed, starting, granted, or a known placebo", () => {
    const unaccounted = MODIFIER_TARGET_LIST.filter(
      (target) =>
        !isConsumedTarget(target) &&
        !STARTING_AND_GRANTS.has(target) &&
        !isKnownPlaceboTarget(target),
    );
    expect(unaccounted).toEqual([]);
  });

  it("every content-authored target is consumed, starting, granted, or a known placebo", () => {
    const unaccounted = [...contentTargets].filter(
      (target) =>
        !isConsumedTarget(target) &&
        !STARTING_AND_GRANTS.has(target) &&
        !isFlavourUnlockTarget(target) &&
        !isKnownPlaceboTarget(target),
    );
    expect(unaccounted).toEqual([]);
  });

  it("every programme-scoped target names a programme that exists", () => {
    // The consumed-target patterns accept any programme name, so a target on a
    // retired or misspelt programme resolved to a modifier nothing reads.
    const domainsText = readFileSync(
      join(contentDir, "research", "domains.yaml"),
      "utf8",
    );
    const programmes = new Set(
      [...domainsText.matchAll(/^ {2}- id: ((?:domain|safety)\.[a-z0-9-]+)$/gm)].map(
        (match) => match[1],
      ),
    );
    expect(programmes.size).toBeGreaterThanOrEqual(10);
    const unknown = [...contentTargets].filter((target) => {
      const match = /^((?:domain|safety)\.[a-z0-9-]+)\.researchOutput$/.exec(target);
      return match?.[1] !== undefined && !programmes.has(match[1]);
    });
    expect(unknown).toEqual([]);
  });

  it("events never use a target that only a researcher ability can route", () => {
    // `domain.x.researchOutput` and its relatives are rewritten to a programme
    // target when a researcher ability is applied. An event modifier is stored
    // exactly as authored, so the same spelling there would change nothing.
    const researcherOnly =
      /target: ((?:(?:domain|safety)\.[a-z0-9-]+|assignedProgramme|pairedProgramme)\.[A-Za-z]+)/g;
    const misused = collectFiles(join(contentDir, "events"), ".yaml").flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(researcherOnly)].map((match) => match[1]),
    );
    expect(misused).toEqual([]);
  });

  it("pending lists never shelter a target the sim already consumes", () => {
    const contradictions = [...contentTargets, ...MODIFIER_TARGET_LIST].filter(
      (target) => isConsumedTarget(target) && isKnownPlaceboTarget(target),
    );
    expect(contradictions).toEqual([]);
  });
});
