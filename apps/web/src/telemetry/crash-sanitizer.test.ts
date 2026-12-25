import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build } from "vite";

import { sanitizeRuntimeFault } from "./crash-sanitizer.ts";

const FAULT = {
  faultId: "runtime-fault:1",
  kind: "presentation" as const,
  scope: "application-shell" as const,
  code: "presentation-render-failed" as const,
  tick: 44,
};
const APP = "https://neolab.ai/assets/index-BOKP2913.js";
const VENDOR = "https://neolab.ai/assets/vendor-Dz7-llj7.js";

function errorWithStack(stack: string, message = "secret model name"): TypeError {
  const error = new TypeError(message);
  error.stack = stack;
  return error;
}

function chromeError(...frames: string[]): TypeError {
  return errorWithStack(
    ["TypeError: secret model name", ...frames.map((frame) => `    at ${frame}`)].join(
      "\n",
    ),
  );
}

const report = (error: unknown) => sanitizeRuntimeFault(FAULT, error);

describe("crash reports", () => {
  it("names the function that failed and nothing about the player or the message", () => {
    const sanitized = report(
      chromeError(
        "Number.value (<anonymous>:6:85)",
        `formatGpuCount (${APP}:8:27519)`,
        `GameShell (${APP}:8:605130)`,
        "user (/Users/alice/private/save.ts:12:1)",
      ),
    );
    expect(sanitized).toEqual({
      fault_kind: "presentation",
      fault_scope: "application-shell",
      fault_code: "presentation-render-failed",
      error_class: "TypeError",
      fault_fingerprint: expect.stringMatching(/^f-[0-9a-f]{8}$/) as string,
      top_app_frame: "formatGpuCount",
      week_bucket: "26-51",
    });
  });

  it("tells faults in different places apart", () => {
    const first = report(chromeError(`calculateRunway (${APP}:7:10)`));
    const second = report(chromeError(`researchVariance (${APP}:7:10)`));
    expect(first.fault_fingerprint).not.toBe(second.fault_fingerprint);
  });

  it("groups one fault across releases, hosts and library upgrades", () => {
    const before = report(
      chromeError(
        `summarize$1 (${APP}:8:1)`,
        `GameShell (${APP}:8:2)`,
        `renderWithHooks (${VENDOR}:14:3)`,
      ),
    );
    const after = report(
      chromeError(
        "summarize$4 (https://html.itch.zone/html/123/assets/index-NEWHASH1.js?v=2:91:7)",
        "GameShell (https://html.itch.zone/html/123/assets/index-NEWHASH1.js?v=2:91:8)",
        "renamedInternal (https://html.itch.zone/html/123/assets/vendor-NEWHASH2.js:1:9)",
      ),
    );
    expect(after.top_app_frame).toBe("summarize");
    expect(after.fault_fingerprint).toBe(before.fault_fingerprint);
  });

  it.each([
    ["Chrome method", `    at RandomOracleV1.uniform (${APP}:7:1)`, "uniform"],
    ["Chrome constructor", `    at new Oracle (${APP}:7:1)`, "Oracle"],
    ["Chrome alias", `    at Object.run [as advance] (${APP}:7:1)`, "run"],
    ["Chrome async", `    at async openSave (${APP}:7:1)`, "openSave"],
    ["Chrome private method", `    at #captureFault (${APP}:7:1)`, "captureFault"],
    ["Firefox and Safari", `uniform@${APP}:7:1`, "uniform"],
    ["Firefox callback", `advanceResearch/results<@${APP}:7:1`, "results"],
    ["Firefox unnamed callback", `advanceResearch/<@${APP}:7:1`, "advanceResearch"],
    ["Firefox async", `async*openSave@${APP}:7:1`, "openSave"],
    ["Safari private method", `#captureFault@${APP}:7:1`, "captureFault"],
  ])("reads a frame from %s", (_browser, line, expected) => {
    expect(report(errorWithStack(line)).top_app_frame).toBe(expected);
  });

  it.each([
    ["an unnamed Chrome callback", `    at ${APP}:7:1`],
    ["an anonymous Chrome function", `    at Object.<anonymous> (${APP}:7:1)`],
    ["an unnamed Firefox or Safari callback", `@${APP}:7:1`],
    ["Safari top-level code", `module code@${APP}:7:1`],
    ["native code", "map@[native code]"],
    ["library code", `    at renderWithHooks (${VENDOR}:14:1)`],
    ["a browser extension", "    at inject (chrome-extension://abc/assets/index.js:1:1)"],
  ])("ignores %s", (_source, line) => {
    expect(report(errorWithStack(line)).top_app_frame).toBe("unknown");
  });

  it("does not read a frame out of the exception message", () => {
    const message = `bad value\n    at secretModel (${APP}:1:1)`;
    const error = errorWithStack(
      `TypeError: ${message}\n    at realFunction (${APP}:7:1)`,
      message,
    );
    expect(report(error).top_app_frame).toBe("realFunction");
  });

  it("copes with thrown values that are not errors or have no stack", () => {
    const withoutStack = new RangeError("no stack");
    Reflect.deleteProperty(withoutStack, "stack");
    expect(report(withoutStack)).toMatchObject({
      error_class: "RangeError",
      top_app_frame: "unknown",
    });
    expect(report("just text")).toMatchObject({
      error_class: "OtherError",
      top_app_frame: "unknown",
    });
  });
});

/**
 * The tests above assume what a released stack looks like. This one builds a
 * crash with the site's own configuration, so a build change that loses the
 * names fails here instead of silently making every report "unknown".
 *
 * Both functions are passed as callbacks because the minifier may fold a function
 * with a single direct call into its caller, name and all.
 */
describe("crash reports from the release build", () => {
  const webDirectory = resolve(import.meta.dirname, "../..");
  // Node reports real paths, and the macOS temporary directory is a link.
  const outputDirectory = realpathSync(mkdtempSync(join(tmpdir(), "neolab-crash-")));
  let stack = "";

  beforeAll(async () => {
    const entry = "virtual:crashing-app";
    await build({
      root: webDirectory,
      configFile: join(webDirectory, "vite.config.ts"),
      mode: "production",
      logLevel: "silent",
      publicDir: false,
      plugins: [
        {
          name: "crashing-app",
          resolveId: (id) => (id === entry ? `\0${entry}` : undefined),
          load: (id) =>
            id === `\0${entry}`
              ? `import { Children } from "react";
                 function readMissingLab(lab) { return lab.name.length + 1; }
                 function describeLab(lab) {
                   const [size] = [lab.missing].map(readMissingLab);
                   return size * 2;
                 }
                 try { Children.map([{ $$typeof: Symbol.for("react.transitional.element") }], describeLab); }
                 catch (error) { console.log(error.stack); }`
              : undefined,
        },
      ],
      build: {
        outDir: outputDirectory,
        emptyOutDir: true,
        rolldownOptions: { input: { index: entry } },
      },
    });
    const entryFile = readdirSync(join(outputDirectory, "assets")).find((file) =>
      file.startsWith("index-"),
    );
    stack = execFileSync(
      process.execPath,
      [join(outputDirectory, "assets", entryFile ?? "missing")],
      { encoding: "utf8", timeout: 20_000 },
    ).replaceAll(pathToFileURL(outputDirectory).href, "https://neolab.ai");
  }, 60_000);

  afterAll(() => {
    rmSync(outputDirectory, { recursive: true, force: true });
  });

  it("names our function and leaves React out", () => {
    expect(stack).toContain("/assets/vendor-");
    const actual = report(errorWithStack(stack, "unused"));
    const ownFramesOnly = report(
      chromeError(`readMissingLab (${APP}:1:1)`, `describeLab (${APP}:1:2)`),
    );
    expect(actual.top_app_frame).toBe("readMissingLab");
    expect(actual.fault_fingerprint).toBe(ownFramesOnly.fault_fingerprint);
  });
});
