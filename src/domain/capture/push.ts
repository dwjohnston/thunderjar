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

// The git arguments that push the captures to a remote, or fetch them from it, in both stores. Capture
// refs are added and never moved, and capture branches only fast-forward, so neither direction needs --force.
import { BRANCH_PREFIX, REF_PREFIX, STORES, type StoreKind } from "./git.ts";
import { branchName } from "./names.ts";

export const REFSPECS: Record<StoreKind, string> = {
  refs: `${REF_PREFIX}/*:${REF_PREFIX}/*`,
  branch: `${BRANCH_PREFIX}/*:${BRANCH_PREFIX}/*`,
};

export type PushOptions = { fetch: boolean; remote: string };

/**
 * The git arguments that push the captures in `stores` to a remote, or fetch both stores from it.
 * A push names only the stores that have captures: git fails on a refspec that matches nothing, and a
 * remote that takes only branches rejects the refs store. Null when there's nothing to push.
 */
export function pushArgs({ fetch, remote }: PushOptions, stores: readonly StoreKind[]): string[] | null {
  if (fetch) return ["fetch", remote, ...STORES.map((store) => REFSPECS[store])];
  if (stores.length === 0) return null;
  // --no-verify: the repository's pre-push hooks are about branches, not records.
  return ["push", "--no-verify", remote, ...stores.map((store) => REFSPECS[store])];
}

/** The git arguments that push one session's capture from its `store`. */
export function sessionPushArgs(remote: string, store: StoreKind, sessionId: string): string[] {
  const ref = store === "refs" ? `${REF_PREFIX}/${sessionId}/*` : branchName(sessionId);
  return ["push", "--no-verify", remote, `${ref}:${ref}`];
}
