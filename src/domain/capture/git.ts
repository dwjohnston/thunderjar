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

// Running git for capture's readers and writers, through the injected Process, and the names of
// capture's refs in both stores.
import type { Services } from "../../services/Services.ts";

/** The refs store: one annotated tag per record, under `refs/thunderjar/capture/<session>/`. */
export const REF_PREFIX = "refs/thunderjar/capture";
/** The branch store: one branch per session, `refs/heads/thunderjar/capture/<session>`. */
export const BRANCH_PREFIX = "refs/heads/thunderjar/capture";

export const STORES = ["refs", "branch"] as const;
export type StoreKind = (typeof STORES)[number];

export type GitDeps = Pick<Services, "process">;
export type GitOptions = { stdin?: string; env?: Record<string, string> };

/** Runs git in `cwd` and returns its output, trimmed. Throws when git fails. */
export async function git(deps: GitDeps, cwd: string, args: string[], options: GitOptions = {}): Promise<string> {
  const result = await deps.process.run(["git", ...args], { cwd, ...options });
  if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed (exit ${result.exitCode}): ${result.stderr.trim()}`);
  return result.stdout.trim();
}

/** Runs git and returns its output, or null when git fails, e.g. `rev-parse HEAD` in an empty repo. */
export async function tryGit(deps: GitDeps, cwd: string, args: string[]): Promise<string | null> {
  const result = await deps.process.run(["git", ...args], { cwd });
  return result.exitCode === 0 ? result.stdout.trim() : null;
}

/** Whether git exits 0, e.g. for `merge-base --is-ancestor`. */
export async function gitSucceeds(deps: GitDeps, cwd: string, args: string[]): Promise<boolean> {
  return (await deps.process.run(["git", ...args], { cwd })).exitCode === 0;
}

/** The top of the git repository `cwd` is in, or null outside one. */
export function repoRoot(deps: GitDeps, cwd: string): Promise<string | null> {
  return tryGit(deps, cwd, ["rev-parse", "--show-toplevel"]);
}

/** The JSON record in a tag or commit message: everything after its first blank line. */
export function parseRecord<T>(message: string): T {
  return JSON.parse(message.slice(message.indexOf("\n\n") + 2)) as T;
}
