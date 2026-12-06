/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Session Id: session_01LCLeLhW7p3Zf3iMZbeL7t9
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

// How Thunderjar's own things are shown as text: an execution's status, a found secret, a
// parameter's resolved value, a metric's statistic. Pure.
import type { ExecutionRecord, FoundSecret } from "../services/RunDataStore/RunDataStore.ts";
import type { Paint } from "../utils/colour.ts";
import { registryHost } from "./config/projectConfig.ts";
import type { Resolved, Stat } from "./declarations.ts";

/** An execution's status, coloured: complete green, failed red, running yellow. */
export const paintStatus = (status: ExecutionRecord["status"], paint: Paint) =>
  (status === "complete" ? paint.green : status === "failed" ? paint.red : paint.yellow)(status);

/** How many paths of the files holding a secret `secretFiles` names before `…`. */
const NAMED_PATHS = 3;

/** How many files hold a secret found in a postrun image, and the first NAMED_PATHS of their paths. */
export const secretFiles = ({ files, paths }: FoundSecret) =>
  `${files} ${files === 1 ? "file" : "files"}: ${paths.slice(0, NAMED_PATHS).join(", ")}${files > NAMED_PATHS ? ", …" : ""}`;

/** Why pushing `reference` failed, and what to check. */
export function pushFailure(reference: string, error: Error): string {
  const repository = reference.slice(0, reference.lastIndexOf(":"));
  return `Pushing ${reference} failed: ${error.message}\nCheck that your Docker login for ${registryHost(repository)} can push to ${repository}: on ghcr.io, a token needs the write:packages scope.`;
}

/** What a parameter's `resolve` returned, as shown: a string as it is, anything else as JSON. */
export const showResolved = (value: Resolved) => (typeof value === "string" ? value : JSON.stringify(value));

/**
 * A metric's statistic as shown: a rate as `<true>/<applicable>`, a count as the number true, any
 * other to one decimal place, and `–` if no score applied.
 */
export function showStat(stat: Stat, value: number | undefined, applicable: number): string {
  if (value === undefined) return "–";
  if (stat === "rate") return `${Math.round(value * applicable)}/${applicable}`;
  if (stat === "count") return String(value);
  return value.toFixed(1);
}
