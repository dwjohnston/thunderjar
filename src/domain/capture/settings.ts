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

// What the environment variables say about capture: whether it's on, and which store new sessions go to.
import { STORES, type StoreKind } from "./git.ts";

export type Variables = Record<string, string | undefined>;

/** Capture is on wherever its hooks are installed, unless `THUNDERJAR_CAPTURE` is `0` or `false`. */
export function captureEnabled(variables: Variables): boolean {
  const value = variables.THUNDERJAR_CAPTURE?.trim().toLowerCase();
  return value !== "0" && value !== "false";
}

/**
 * The store for new sessions: `THUNDERJAR_CAPTURE_STORE` when set, else `branch` in a Claude Code cloud
 * session (`CLAUDE_CODE_REMOTE=true`), whose GitHub proxy pushes only branches, else `refs`.
 * Throws for any other value, which a hook logs.
 */
export function configuredStore(variables: Variables): StoreKind {
  const value = variables.THUNDERJAR_CAPTURE_STORE?.trim().toLowerCase();
  if (value) {
    if ((STORES as readonly string[]).includes(value)) return value as StoreKind;
    throw new Error(`THUNDERJAR_CAPTURE_STORE is ${JSON.stringify(variables.THUNDERJAR_CAPTURE_STORE)}: use ${STORES.join(" or ")}`);
  }
  return variables.CLAUDE_CODE_REMOTE?.trim().toLowerCase() === "true" ? "branch" : "refs";
}

/** Whether a hook logs each step: `THUNDERJAR_CAPTURE_LOG_LEVEL=verbose`. */
export function verboseLogging(variables: Variables): boolean {
  return variables.THUNDERJAR_CAPTURE_LOG_LEVEL?.trim().toLowerCase() === "verbose";
}
