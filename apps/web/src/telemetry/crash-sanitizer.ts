import type { RuntimeFault } from "../runtime/browser-game-runtime.ts";
import { weekBucket } from "./analytics-events.ts";

export interface SanitizedRuntimeFault {
  readonly fault_kind: string;
  readonly fault_scope: string;
  readonly fault_code: string;
  readonly error_class: string;
  readonly fault_fingerprint: string;
  readonly top_app_frame: string;
  readonly week_bucket: string;
}

const SAFE_ERROR_CLASSES = new Set([
  "Error",
  "TypeError",
  "RangeError",
  "ReferenceError",
  "SyntaxError",
]);

export function sanitizeRuntimeFault(
  fault: RuntimeFault,
  error: unknown,
): SanitizedRuntimeFault {
  const errorClass =
    error instanceof Error && SAFE_ERROR_CLASSES.has(error.name)
      ? error.name
      : "OtherError";
  const frames = error instanceof Error ? safeApplicationFrames(error) : [];
  const topFrame = frames[0] ?? "unknown";
  const fingerprintSource = [
    fault.kind,
    fault.scope,
    fault.code,
    errorClass,
    ...frames.slice(0, 4),
  ].join("|");
  return {
    fault_kind: fault.kind,
    fault_scope: fault.scope,
    fault_code: fault.code,
    error_class: errorClass,
    fault_fingerprint: fnv1a(fingerprintSource),
    top_app_frame: topFrame,
    week_bucket: weekBucket(fault.tick),
  };
}

/**
 * One stack line from a released bundle: `at name (url)` in Chrome, `name@url`
 * in Firefox and Safari. Only our own chunks count. React and the other
 * libraries are built into `vendor` (see vite.config.ts), so upgrading one does
 * not change the fingerprint of an old fault.
 */
const RELEASED_FRAME =
  /^\s*(?:at (.+) \(|(.*)@)https?:\/\/[^\s()@]+\/assets\/(?!vendor-|rolldown-runtime-)[\w.-]+\.js(?:\?[^\s()@]*)?:\d+:\d+\)?$/;

/**
 * Names of our own functions on the stack, innermost first. The release build
 * keeps function names because file paths do not survive bundling. The minifier
 * can fold a function with a single call into its caller; a fault there carries
 * the caller's name.
 *
 * Safari omits callers that return another call directly, so one fault can have
 * a different fingerprint there. Its top frame is usually the same.
 */
function safeApplicationFrames(error: Error): string[] {
  const frames = new Set<string>();
  for (const line of stackWithoutMessage(error).split("\n")) {
    const match = RELEASED_FRAME.exec(line);
    const name = functionName(match?.[1] ?? match?.[2] ?? "");
    if (name !== undefined) frames.add(name);
  }
  return [...frames];
}

/** Chrome starts the stack with the message, which could imitate a frame. */
function stackWithoutMessage(error: Error): string {
  const stack = error.stack ?? "";
  const header = `${error.name}: ${error.message}`;
  return stack.startsWith(header) ? stack.slice(header.length) : stack;
}

/**
 * Reduces the browsers' spellings of a function to its own name:
 * `Oracle.draw`, `new Oracle`, `Object.run [as advance]` and `outer/inner<`.
 */
function functionName(described: string): string | undefined {
  const plain = described.replace(/ \[as [^\]]*\]$/, "");
  // Top-level module code and unnamed callbacks say nothing about the location.
  if (/(?:^| )code$|<anonymous>$/.test(plain)) return undefined;
  const name = /([\w$]+)[^\w$]*$/.exec(plain)?.[1];
  // The bundler numbers functions that share a name, in no lasting order.
  return name?.replace(/\$\d+$/, "").slice(0, 100);
}

function fnv1a(input: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `f-${(hash >>> 0).toString(16).padStart(8, "0")}`;
}
