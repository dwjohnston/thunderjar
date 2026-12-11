/*
 * 🤖 This file was created with AI
 *
 * Harness: Claude Code
 * Session Id: session_01LCLeLiFAvaM4X8UPgmvECj
 *
 * Humans: add your notes here
 */

// The branch store: each session's records as commits on one branch, `refs/heads/thunderjar/capture/<session>`,
// for remotes that take only branches, e.g. Claude Code's cloud sessions, whose GitHub proxy pushes
// nothing outside refs/heads/. Git won't point a branch at a tag object, so the record is in the commit.
//
// One commit per record, oldest first, each the parent of the next:
//
//   thunderjar capture: <session> start       tree: the start snapshot, no parent
//   thunderjar capture: <session> turn-1      tree: turn 1's snapshot, parent: start's commit
//   …
//
// The message is that first line, a blank line, then the record as JSON, as in the refs store's tags.
// A record is only ever appended: update-ref checks the old tip, so the branch only fast-forwards.
import { BRANCH_SUBJECT, type BranchEntry, type RecordKind, readBranchAt } from "../../domain/capture/captures.ts";
import { BRANCH_PREFIX, git, gitSucceeds, tryGit } from "../../domain/capture/git.ts";
import { branchName, recordSubject, refName } from "../../domain/capture/names.ts";
import type { StartRecord, TurnRecord } from "../../domain/capture/records.ts";
import type { Services } from "../../services/Services.ts";
import { commitTree, refExists, writeRecord } from "./git.ts";

type Git = Pick<Services, "process">;

/** The session's records on its branch, oldest first. Empty without the branch. */
export async function readBranch(root: string, sessionId: string, deps: Git): Promise<BranchEntry[]> {
  const branch = branchName(sessionId);
  return (await refExists(root, branch, deps)) ? readBranchAt(deps, root, branch) : [];
}

/** Whether the session has a branch, whose first commit is its start. */
export function branchHasStart(root: string, sessionId: string, deps: Git): Promise<boolean> {
  return refExists(root, branchName(sessionId), deps);
}

/** The number of the session's next turn on its branch: one more than the tip's. */
export async function branchNextTurn(root: string, sessionId: string, deps: Git): Promise<number> {
  const subject = (await tryGit(deps, root, ["log", "-1", "--format=%s", branchName(sessionId)])) ?? "";
  return Number(subject.match(BRANCH_SUBJECT)?.[1]?.match(/^turn-(\d+)$/)?.[1] ?? 0) + 1;
}

/**
 * Appends a record to the session's branch: a commit of `tree`, whose parent is the branch's tip. `start`
 * creates the branch, and fails if it exists; a turn fails without it. Never moves the branch except
 * forward, and fails if another write moved it first.
 */
export async function appendBranchRecord(root: string, sessionId: string, kind: RecordKind, tree: string, record: StartRecord | TurnRecord, deps: Git): Promise<string> {
  const branch = branchName(sessionId);
  const tip = kind === "start" ? null : await git(deps, root, ["rev-parse", "--verify", `${branch}^{commit}`]);
  const commit = await commitTree(root, tree, [tip], `${recordSubject(sessionId, kind)}\n\n${JSON.stringify(record, null, 2)}\n`, {}, deps);
  // The old value, or empty for none, makes update-ref fail unless the branch is still where we read it.
  await git(deps, root, ["update-ref", "-m", "thunderjar capture", branch, commit, tip ?? ""]);
  return commit;
}

/** The session IDs that have a branch. */
export async function branchSessions(root: string, deps: Git): Promise<string[]> {
  return (await git(deps, root, ["for-each-ref", "--format=%(refname)", `${BRANCH_PREFIX}/`]))
    .split("\n")
    .filter(Boolean)
    .map((ref) => ref.slice(BRANCH_PREFIX.length + 1));
}

export type ImportResult = { imported: string[]; skipped: string[] };

/**
 * Copies every branch-store record into the refs store, as `refs/thunderjar/capture/<session>/<kind>`.
 * Never overwrites a ref that exists, so it can run again, and leaves the branches as they are.
 *
 * Each tag points at a new commit of the record's tree, as the hooks write them: its parent is the HEAD
 * the record names, where this repository has that commit, and its dates are the branch commit's.
 */
export async function importBranches(root: string, deps: Git): Promise<ImportResult> {
  const result: ImportResult = { imported: [], skipped: [] };
  for (const sessionId of await branchSessions(root, deps)) {
    for (const entry of await readBranch(root, sessionId, deps)) {
      const ref = refName(sessionId, entry.kind);
      if (await refExists(root, ref, deps)) {
        result.skipped.push(ref);
        continue;
      }
      const head = entry.record.kind === "start" ? entry.record.repository.headAtStart : entry.record.repository.headAtStop;
      const parent = head && (await gitSucceeds(deps, root, ["cat-file", "-e", `${head}^{commit}`])) ? head : null;
      const dates = { GIT_AUTHOR_DATE: entry.committedAt, GIT_COMMITTER_DATE: entry.committedAt };
      const commit = await commitTree(root, entry.tree, [parent], `${recordSubject(sessionId, entry.kind)}\n`, dates, deps);
      await writeRecord(root, ref, commit, entry.record, deps);
      result.imported.push(ref);
    }
  }
  return result;
}
