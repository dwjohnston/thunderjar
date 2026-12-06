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

// The captures in a repository, from both stores, each with a verdict, to triage which would make good evals.
//
// Verdicts, the first that applies:
//   incomplete     a start with no turns
//   question       the last turn's tree is the same as start's tree
//   rewritten      historyRewritten on any turn
//   one-shot       1 turn
//   few-shot       2-3 turns
//   conversation   more than 3 turns
import { BRANCH_PREFIX, git, type GitDeps, parseRecord, REF_PREFIX, STORES, type StoreKind } from "./git.ts";
import type { StartRecord, TurnRecord } from "./records.ts";

export const VERDICTS = ["incomplete", "question", "rewritten", "one-shot", "few-shot", "conversation"] as const;
export type Verdict = (typeof VERDICTS)[number];

/** The most turns a `few-shot` capture can have. A first guess: change it freely. */
export const FEW_SHOT_MAX_TURNS = 3;

export type Capture = {
  session: string;
  verdict: Verdict;
  turns: number;
  startedAt: string;
  prompt: string;
  /** The stores holding the session's records: both once `capture import` has copied a branch. */
  stores: StoreKind[];
  startTree: string;
  lastTree: string | null;
  start: StartRecord;
  turnRecords: TurnRecord[];
};

export function verdictOf(capture: Pick<Capture, "startTree" | "lastTree" | "turnRecords">): Verdict {
  const turns = capture.turnRecords.length;
  if (turns === 0) return "incomplete";
  if (capture.lastTree === capture.startTree) return "question";
  if (capture.turnRecords.some((turn) => turn.repository.historyRewritten)) return "rewritten";
  if (turns === 1) return "one-shot";
  if (turns <= FEW_SHOT_MAX_TURNS) return "few-shot";
  return "conversation";
}

type Stored<T> = { record: T; tree: string };
type SessionRecords = { start?: Stored<StartRecord>; turns: Map<number, Stored<TurnRecord>>; stores: Set<StoreKind> };

/** A capture ref, in either store, and the object it points at: a tag in the refs store, a commit in the branch store. */
export type CaptureRef = { ref: string; oid: string };

/** The session and store of a capture ref, and in the refs store its record's kind. Undefined for any other ref. */
export function parseCaptureRef(ref: string): { session: string; store: StoreKind; kind?: string } | undefined {
  if (ref.startsWith(`${BRANCH_PREFIX}/`)) {
    const session = ref.slice(BRANCH_PREFIX.length + 1);
    return session && !session.includes("/") ? { session, store: "branch" } : undefined;
  }
  if (!ref.startsWith(`${REF_PREFIX}/`)) return undefined;
  const [session, kind, ...rest] = ref.slice(REF_PREFIX.length + 1).split("/");
  return session && kind && rest.length === 0 ? { session, store: "refs", kind } : undefined;
}

/** The capture refs in this repository, in both stores. */
export async function localCaptureRefs(deps: GitDeps, root: string): Promise<CaptureRef[]> {
  return (await git(deps, root, ["for-each-ref", "--format=%(refname) %(objectname)", `${REF_PREFIX}/`, `${BRANCH_PREFIX}/`]))
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [ref, oid] = line.split(" ");
      return { ref: ref!, oid: oid! };
    });
}

/** `start` or `turn-<n>`: which of a session's records. */
export type RecordKind = "start" | `turn-${number}`;

/** One record on a session's branch: its commit, the snapshot's tree, and when it was committed. */
export type BranchEntry = { kind: RecordKind; commit: string; tree: string; committedAt: string; record: StartRecord | TurnRecord };

/** The first line of a branch-store commit's message. */
export const BRANCH_SUBJECT = /^thunderjar capture: \S+ (start|turn-\d+)$/;

/** The records on a session's branch whose tip is `revision`, e.g. a commit fetched from a remote, oldest first. */
export async function readBranchAt(deps: GitDeps, root: string, revision: string): Promise<BranchEntry[]> {
  // -z ends each commit with NUL; %x00 splits its fields. A JSON record never holds a NUL.
  const fields = (await git(deps, root, ["log", "-z", "--first-parent", "--reverse", "--format=%H%x00%T%x00%cI%x00%B", revision])).split("\0");
  const entries: BranchEntry[] = [];
  for (let i = 0; i + 3 < fields.length; i += 4) {
    const [commit, tree, committedAt, message] = [fields[i]!.trim(), fields[i + 1]!, fields[i + 2]!, fields[i + 3]!];
    const kind = message.split("\n")[0]?.match(BRANCH_SUBJECT)?.[1] as RecordKind | undefined;
    if (!kind) continue;
    entries.push({ kind, commit, tree, committedAt, record: parseRecord(message) });
  }
  return entries;
}

/** The records in the refs store, by session. */
async function readRefsStore(deps: GitDeps, root: string, refs: CaptureRef[], into: Map<string, SessionRecords>) {
  for (const { ref, oid } of refs) {
    const parsed = parseCaptureRef(ref);
    if (parsed?.store !== "refs") continue;
    const { session, kind } = parsed;
    const turn = kind!.match(/^turn-(\d+)$/)?.[1];
    if (kind !== "start" && !turn) continue;
    const entry = sessionOf(into, session);
    entry.stores.add("refs");
    const stored = { record: parseRecord(await git(deps, root, ["cat-file", "tag", oid])), tree: await git(deps, root, ["rev-parse", `${oid}^{tree}`]) };
    if (kind === "start") entry.start = stored as Stored<StartRecord>;
    else entry.turns.set(Number(turn), stored as Stored<TurnRecord>);
  }
}

/** The records in the branch store, by session. A record the refs store has too is left as the refs store has it. */
async function readBranchStore(deps: GitDeps, root: string, refs: CaptureRef[], into: Map<string, SessionRecords>) {
  for (const { ref, oid } of refs) {
    const parsed = parseCaptureRef(ref);
    if (parsed?.store !== "branch") continue;
    const entry = sessionOf(into, parsed.session);
    entry.stores.add("branch");
    for (const { record, tree } of await readBranchAt(deps, root, oid)) {
      if (record.kind === "start") entry.start ??= { record, tree };
      else if (!entry.turns.has(record.turn)) entry.turns.set(record.turn, { record, tree });
    }
  }
}

function sessionOf(sessions: Map<string, SessionRecords>, session: string): SessionRecords {
  const entry = sessions.get(session) ?? { turns: new Map(), stores: new Set<StoreKind>() };
  sessions.set(session, entry);
  return entry;
}

/** Every capture in the repository, from both stores, merged by session, oldest first. */
export async function listCaptures(deps: GitDeps, root: string): Promise<Capture[]> {
  return capturesOf(deps, root, await localCaptureRefs(deps, root));
}

/**
 * The captures `refs` hold, merged by session, oldest first. Their objects must be in this repository, but
 * the refs needn't be, e.g. a remote's, fetched without refs. A session with no start record is left out.
 */
export async function capturesOf(deps: GitDeps, root: string, refs: CaptureRef[]): Promise<Capture[]> {
  const sessions = new Map<string, SessionRecords>();
  await readRefsStore(deps, root, refs, sessions);
  await readBranchStore(deps, root, refs, sessions);

  const captures: Capture[] = [];
  for (const [session, { start, turns, stores }] of sessions) {
    if (!start) continue;
    const ordered = [...turns.entries()].sort(([a], [b]) => a - b).map(([, turn]) => turn);
    const turnRecords = ordered.map((turn) => turn.record);
    const capture = { startTree: start.tree, lastTree: ordered.at(-1)?.tree ?? null, turnRecords };
    captures.push({
      session,
      verdict: verdictOf(capture),
      turns: turnRecords.length,
      startedAt: start.record.capturedAt,
      prompt: start.record.prompt,
      stores: STORES.filter((store) => stores.has(store)),
      start: start.record,
      ...capture,
    });
  }
  return captures.sort((a, b) => a.startedAt.localeCompare(b.startedAt));
}
