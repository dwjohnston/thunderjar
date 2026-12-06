#!/usr/bin/env bun
/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Model: claude-opus-5-5
 * Session Id: session_01LCLeLiDEM5mQ2hbv6fEsGg
 * Supervising engineer: Claude <noreply@anthropic.com>
 *
 *
 * Humans: add your notes here
 *
 *
 */
import { $ } from "bun";
import { inScope, inSyncScope, SYNC_RULE, violations, type Violation } from "./rules";

const REPO_ROOT = Bun.fileURLToPath(new URL("../..", import.meta.url)).replace(/\/$/, "");
const ALLOWLIST_PATH = Bun.fileURLToPath(new URL("allowlist.json", import.meta.url));

function help() {
  console.log(`
Fails when code outside the injected services reaches the outside world directly
(clock, timers, randomness, env, files, shell, network, stdio). See scripts/ambient/README.md.

Files on the allowlist (scripts/ambient/allowlist.json) may still do so, but the list only shrinks:
a listed file that no longer violates, or no longer exists, fails the check too.

Usage:
  bun scripts/ambient/check.ts

Options:
  -h, --help   Show this message
`);
}

if (import.meta.main) {
  if (Bun.argv.includes("-h") || Bun.argv.includes("--help")) {
    help();
    process.exit(0);
  }
  const out = await $`git ls-files --cached --others --exclude-standard -- 'src/*.ts' 'src/*.tsx'`.cwd(REPO_ROOT).text();
  const paths = out.split("\n").filter((p) => inScope(p) || inSyncScope(p));
  const sources = new Map(await Promise.all(paths.map(async (p) => [p, await Bun.file(`${REPO_ROOT}/${p}`).text()] as const)));
  const allowlist: string[] = await Bun.file(ALLOWLIST_PATH).json();
  const result = main(sources, allowlist);
  if (!result.ok) {
    console.error(result.message);
    process.exit(1);
  }
}

export type CheckResult = { ok: boolean; message: string; newViolations: Violation[]; stale: string[]; unsorted: boolean };

/** Checks `sources` (path to source) against `allowlist`. */
export function main(sources: Map<string, string>, allowlist: string[]): CheckResult {
  const allowed = new Set(allowlist);
  const all = [...sources].flatMap(([path, source]) => [
    ...(inScope(path) ? violations(path, source) : []),
    ...(inSyncScope(path) ? violations(path, source, [SYNC_RULE]) : []),
  ]);
  const violators = new Set(all.map((v) => v.path));
  const newViolations = all.filter((v) => !allowed.has(v.path));
  const stale = allowlist.filter((p) => !violators.has(p));
  const unsorted = allowlist.join("\n") !== [...new Set(allowlist)].sort().join("\n");

  const parts: string[] = [];
  if (newViolations.length > 0) {
    parts.push(
      "Ambient non-determinism outside src/services. Inject the service from src/services instead (e.g. Clock, Random, Fs), and take it as a dependency:",
      ...newViolations.map((v) => `  ${v.path}:${v.line}  ${v.kind}  ${v.text}`),
    );
  }
  if (stale.length > 0) {
    parts.push(
      "These files are on the allowlist but no longer violate, or no longer exist. Remove them from scripts/ambient/allowlist.json:",
      ...stale.map((p) => `  ${p}`),
    );
  }
  if (unsorted) parts.push("scripts/ambient/allowlist.json must be sorted, with no duplicates.");
  return { ok: parts.length === 0, message: parts.join("\n"), newViolations, stale, unsorted };
}
