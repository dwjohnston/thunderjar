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

// The names capture gives its refs, branches and commits.
import { BRANCH_PREFIX, REF_PREFIX } from "./git.ts";
import type { RecordKind } from "./captures.ts";

// Harness session IDs are UUIDs, or OpenCode's `ses_…`. Anything else could make an invalid or surprising ref name.
const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** The ref of a session's `kind` record in the refs store. Throws for a session ID that isn't safe in a ref name. */
export function refName(sessionId: string, kind: RecordKind): string {
  if (!SESSION_ID.test(sessionId) || sessionId.includes("..") || sessionId.endsWith(".lock")) {
    throw new Error(`can't use session ID ${JSON.stringify(sessionId)} in a ref name`);
  }
  return `${REF_PREFIX}/${sessionId}/${kind}`;
}

/** The session's branch in the branch store. Checks the session ID as `refName` does. */
export function branchName(sessionId: string): string {
  refName(sessionId, "start");
  return `${BRANCH_PREFIX}/${sessionId}`;
}

/** The first line of a snapshot commit's message, and of a branch-store commit's. */
export function recordSubject(sessionId: string, kind: RecordKind): string {
  return `thunderjar capture: ${sessionId} ${kind}`;
}
