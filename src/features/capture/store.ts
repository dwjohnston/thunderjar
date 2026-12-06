/*
 * 🤖 This file was created with AI
 *
 * Harness: Claude Code
 * Session Id: session_01LCLeLiFAvaM4X8UPgmvECj
 *
 * Humans: add your notes here
 */

// Where the hooks write a session's records: the refs store, one annotated tag per record under
// refs/thunderjar/capture/<session>/, or the branch store, one commit per record on
// refs/heads/thunderjar/capture/<session> (see branch.ts). `THUNDERJAR_CAPTURE_STORE` picks one for new
// sessions; a session stays in the store its start is in. Readers read both, whatever it says.
import type { RecordKind } from "../../domain/capture/captures.ts";
import type { StoreKind } from "../../domain/capture/git.ts";
import { branchName, recordSubject, refName } from "../../domain/capture/names.ts";
import type { StartRecord, TurnRecord } from "../../domain/capture/records.ts";
import type { Services } from "../../services/Services.ts";
import { appendBranchRecord, branchHasStart, branchNextTurn, readBranch } from "./branch.ts";
import { commitTree, nextTurn, readRecord, refExists, writeRecord } from "./git.ts";

type Git = Pick<Services, "process">;

/** The store the session's start is in, if any. */
export async function startedIn(root: string, sessionId: string, deps: Git): Promise<StoreKind | null> {
  if (await refExists(root, refName(sessionId, "start"), deps)) return "refs";
  if (await branchHasStart(root, sessionId, deps)) return "branch";
  return null;
}

/** The number of the session's next turn in `store`. */
export function nextTurnIn(root: string, store: StoreKind, sessionId: string, deps: Git): Promise<number> {
  return store === "refs" ? nextTurn(root, sessionId, deps) : branchNextTurn(root, sessionId, deps);
}

/** The session's `kind` record in `store`. Throws when it has none. */
export async function readRecordIn<T extends StartRecord | TurnRecord>(root: string, store: StoreKind, sessionId: string, kind: RecordKind, deps: Git): Promise<T> {
  if (store === "refs") return readRecord<T>(root, refName(sessionId, kind), deps);
  const entry = (await readBranch(root, sessionId, deps)).find((candidate) => candidate.kind === kind);
  if (!entry) throw new Error(`no ${kind} for session ${sessionId} on its branch`);
  return entry.record as T;
}

/** A record to write: which of the session's it is, its snapshot's tree, and the HEAD it was taken at. */
export type NewRecord = { sessionId: string; kind: RecordKind; tree: string; head: string | null; record: StartRecord | TurnRecord };

/**
 * Writes a record of the snapshot `tree` into `store`. In the refs store, a commit of `tree` whose parent is
 * `head`, under a tag at the record's ref; in the branch store, a commit appended to the session's branch.
 * Returns the ref written, a tag ref or the session's branch, and the record's commit.
 */
export async function writeRecordIn(root: string, store: StoreKind, { sessionId, kind, tree, head, record }: NewRecord, deps: Git): Promise<{ ref: string; commit: string }> {
  if (store === "branch") {
    const commit = await appendBranchRecord(root, sessionId, kind, tree, record, deps);
    return { ref: branchName(sessionId), commit };
  }
  const ref = refName(sessionId, kind);
  const commit = await commitTree(root, tree, [head], `${recordSubject(sessionId, kind)}\n`, {}, deps);
  await writeRecord(root, ref, commit, record, deps);
  return { ref, commit };
}
