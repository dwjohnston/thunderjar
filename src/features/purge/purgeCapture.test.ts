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

// `purge capture`, on a git repository held in memory: a FakeProcess answers each git command from
// the refs and objects of the repository and of its remote, `origin`.
import { describe, expect, test } from "bun:test";
import type { StartRecord, TurnRecord } from "../../domain/capture/records.ts";
import { FakeClock } from "../../services/Clock/FakeClock.ts";
import { FakeDisplayer } from "../../services/Displayer/FakeDisplayer.ts";
import { FakeEnv } from "../../services/Env/FakeEnv.ts";
import { FakeIo } from "../../services/Io/FakeIo.ts";
import { FakeProcess, type ProcessCall, type ScriptedOutput } from "../../services/Process/FakeProcess.ts";
import { purgeCapture, type PurgeCaptureOptions } from "./purgeCapture.ts";

const NOW = Date.parse("2026-10-06T12:00:00Z");
const DAY = 86_400_000;
const ROOT = "/repo";
const EMPTY_TREE = "tree-empty";
const CHANGED_TREE = "tree-changed";

/** A tag of the refs store, or the commits of a session's branch, oldest first. */
type GitObject = { tag: StartRecord | TurnRecord; tree: string } | { commits: { record: StartRecord | TurnRecord; tree: string }[] };

/** A git repository and its remote: the refs of each, every object by ID, and the IDs of those the repository has. */
class FakeGit {
  readonly local = new Map<string, string>();
  readonly remote = new Map<string, string>();
  readonly objects = new Map<string, GitObject>();
  readonly present = new Set<string>();
  /** False outside a repository. */
  inRepository = true;

  /** Adds `object` at `ref`, here, and on the remote too if `pushed`. */
  add(ref: string, object: GitObject, { here = true, pushed = false } = {}) {
    const oid = `oid-${this.objects.size + 1}`;
    this.objects.set(oid, object);
    if (here) {
      this.local.set(ref, oid);
      this.present.add(oid);
    }
    if (pushed) this.remote.set(ref, oid);
  }

  answer = ({ argv, stdin = "" }: ProcessCall): ScriptedOutput => {
    const [, command, ...args] = argv;
    const sorted = (refs: Map<string, string>) => [...refs].sort(([a], [b]) => a.localeCompare(b));
    if (command === "rev-parse" && args[0] === "--show-toplevel") return this.inRepository ? { stdout: `${ROOT}\n` } : { exitCode: 128, stderr: "fatal: not a git repository" };
    if (command === "for-each-ref") return { stdout: sorted(this.local).map(([ref, oid]) => `${ref} ${oid}\n`).join("") };
    if (command === "ls-remote") {
      if (args[0] !== "origin") return { exitCode: 128, stderr: `fatal: '${args[0]}' does not appear to be a git repository` };
      // A tag is listed twice: itself, and the commit it points at.
      return { stdout: sorted(this.remote).map(([ref, oid]) => `${oid}\t${ref}\n${"tag" in this.objects.get(oid)! ? `peeled\t${ref}^{}\n` : ""}`).join("") };
    }
    if (command === "cat-file" && args[0] === "-e") return { exitCode: this.present.has(args[1]!) ? 0 : 1 };
    if (command === "cat-file" && args[0] === "tag") {
      const object = this.objects.get(args[1]!)!;
      if (!("tag" in object)) return { exitCode: 128, stderr: "fatal: not a tag" };
      return { stdout: `object abc\ntype commit\ntag thunderjar\ntagger Thunderjar capture\n\n${JSON.stringify(object.tag, null, 2)}\n` };
    }
    if (command === "rev-parse") return { stdout: `${(this.objects.get(args[0]!.replace("^{tree}", "")) as { tree: string }).tree}\n` };
    if (command === "log") {
      const object = this.objects.get(args.at(-1)!)!;
      if (!("commits" in object)) return { exitCode: 128, stderr: "fatal: not a commit" };
      return {
        stdout: object.commits
          .map(({ record, tree }, i) => {
            const kind = record.kind === "start" ? "start" : `turn-${record.turn}`;
            return `commit-${i}\0${tree}\0${record.capturedAt}\0thunderjar capture: ${record.agent.sessionId} ${kind}\n\n${JSON.stringify(record, null, 2)}\n\0`;
          })
          .join(""),
      };
    }
    if (command === "fetch") {
      for (const ref of stdin.split("\n").filter(Boolean)) this.present.add(this.remote.get(ref)!);
      return {};
    }
    if (command === "update-ref") {
      for (const line of stdin.split("\n").filter(Boolean)) this.local.delete(line.replace(/^delete /, ""));
      return {};
    }
    if (command === "push") {
      for (const ref of args.slice(args.indexOf("--delete") + 1)) this.remote.delete(ref);
      return {};
    }
    throw new Error(`FakeGit: no answer for git ${[command, ...args].join(" ")}`);
  };
}

const agent = (session: string) => ({
  harness: "claude-code" as const,
  harnessVersion: null,
  harnessSurface: null,
  effort: null,
  sessionId: session,
  transcriptPath: null,
  permissionMode: null,
});

const start = (session: string, prompt: string, daysAgo: number): StartRecord => ({
  schemaVersion: 1,
  kind: "start",
  capturedAt: new Date(NOW - daysAgo * DAY).toISOString(),
  prompt,
  agent: agent(session),
  repository: { root: ROOT, branch: "main", headAtStart: null, dirty: false },
});

const turn = (session: string, number: number, daysAgo: number): TurnRecord => ({
  schemaVersion: 1,
  kind: "turn",
  capturedAt: new Date(NOW - daysAgo * DAY).toISOString(),
  turn: number,
  prompt: null,
  laterPrompts: [],
  agent: { ...agent(session), model: null, models: [], turnId: null },
  repository: { branch: "main", headAtStop: null, agentCommits: [], leftUncommitted: [], historyRewritten: false },
  lastAssistantMessage: null,
});

const REFS = "refs/thunderjar/capture";
const BRANCHES = "refs/heads/thunderjar/capture";

/**
 * A repository with three captures, each here, and on the remote if `pushed`:
 * - old-incomplete: in the refs store, 40 days ago, with no turn
 * - a-question: in the refs store, 2 days ago, its turn's tree its start's
 * - new-one-shot: in the branch store, now, its turn's tree another
 */
function setUp({ pushed = false, here = true, stdin = "pipe" as "pipe" | "terminal" } = {}) {
  const git = new FakeGit();
  const where = { pushed, here };
  git.add(`${REFS}/old-incomplete/start`, { tag: start("old-incomplete", "Fix the old bug", 40), tree: EMPTY_TREE }, where);
  git.add(`${REFS}/a-question/start`, { tag: start("a-question", "What does this do?", 2), tree: EMPTY_TREE }, where);
  git.add(`${REFS}/a-question/turn-1`, { tag: turn("a-question", 1, 2), tree: EMPTY_TREE }, where);
  git.add(
    `${BRANCHES}/new-one-shot`,
    {
      commits: [
        { record: start("new-one-shot", "Add a --json flag to show\nand more", 0), tree: EMPTY_TREE },
        { record: turn("new-one-shot", 1, 0), tree: CHANGED_TREE },
      ],
    },
    where,
  );
  const process = new FakeProcess().on(({ argv, cwd }) => argv[0] === "git" && cwd !== undefined, git.answer);
  const deps = { process, clock: new FakeClock(NOW), displayer: new FakeDisplayer(), io: new FakeIo({ stdin }), env: FakeEnv({ cwd: `${ROOT}/src` }) };
  const purge = (sessions: string[], options: Partial<PurgeCaptureOptions> = {}) => purgeCapture(sessions, { from: "local", remote: "origin", ...options }, deps);
  return { ...deps, git, purge };
}

const sorted = (refs: Map<string, string>) => [...refs.keys()].sort();

test("--verdict --dry-run lists the sessions it would delete, with verdict, age and prompt, and deletes nothing", async () => {
  const { purge, displayer, git } = setUp();
  const before = sorted(git.local);

  expect(await purge([], { verdict: "incomplete", dryRun: true })).toBe(0);
  expect(displayer.printed).toEqual(['old-incomplete  incomplete  40d  "Fix the old bug"', "1 session would be deleted."]);
  expect(displayer.errors).toEqual([]);
  expect(sorted(git.local)).toEqual(before);
});

test("git is run in the top of the repository the command was run in", async () => {
  const { purge, process } = setUp();

  await purge([], { all: true, dryRun: true });

  expect(process.calls[0]).toEqual({ argv: ["git", "rev-parse", "--show-toplevel"], cwd: `${ROOT}/src` });
  expect(process.calls.slice(1).every(({ cwd }) => cwd === ROOT)).toBe(true);
});

test("session IDs with --yes delete their refs in both stores, and leave the rest", async () => {
  const { purge, displayer, git } = setUp();

  expect(await purge(["old-incomplete", "new-one-shot"], { yes: true })).toBe(0);
  expect(displayer.errors).toEqual([]);
  expect(displayer.printed.at(-1)).toBe("2 sessions deleted.");
  expect(sorted(git.local)).toEqual([`${REFS}/a-question/start`, `${REFS}/a-question/turn-1`]);
});

describe("refusals", () => {
  test.each<[string[], Partial<PurgeCaptureOptions>, string]>([
    [[], {}, "Say which captures to purge: session IDs, --older-than <age>, --verdict <verdict>, or --all."],
    [["a-question"], { all: true }, "Give session IDs or --all: only one of them."],
    [["a-question", "nope"], {}, "No capture of session nope. `thunderjar capture list` shows the captures."],
    [["a-question"], {}, "Not deleting without asking, and there's no terminal to ask on. Pass --yes to delete, or --dry-run to see what would be."],
    [[], { all: true, from: "remote", remote: "upstream" }, "git ls-remote upstream refs/thunderjar/capture/* refs/heads/thunderjar/capture/* failed (exit 128): fatal: 'upstream' does not appear to be a git repository"],
  ])("%p %p", async (sessions, options, message) => {
    const { purge, displayer, git } = setUp();
    const before = sorted(git.local);

    expect(await purge(sessions, options)).toBe(1);
    expect(displayer.errors).toEqual([message]);
    expect(sorted(git.local)).toEqual(before);
  });

  test("outside a git repository", async () => {
    const { purge, displayer, git } = setUp();
    git.inRepository = false;

    expect(await purge([], { all: true })).toBe(1);
    expect(displayer.errors).toEqual(["Not in a git repository: captures are kept in one."]);
  });
});

describe("asking, on a terminal", () => {
  test("yes deletes, and the question says where from", async () => {
    const { purge, displayer, io, git } = setUp({ pushed: true, stdin: "terminal" });
    io.stdin.type("yes\n");

    expect(await purge(["a-question"], { from: "all" })).toBe(0);
    expect(displayer.written).toBe("Delete them, here and from origin? [y/N] ");
    expect(git.local.has(`${REFS}/a-question/start`)).toBe(false);
  });

  test("anything else deletes nothing", async () => {
    const { purge, displayer, io, git } = setUp({ stdin: "terminal" });
    io.stdin.type("\n");

    expect(await purge(["a-question"])).toBe(0);
    expect(displayer.written).toBe("Delete them? [y/N] ");
    expect(displayer.printed.at(-1)).toBe("Nothing was deleted.");
    expect(git.local.size).toBe(4);
  });
});

test("--older-than picks sessions by when they started, counted back from the clock, oldest first", async () => {
  const { purge, displayer } = setUp();

  expect(await purge([], { olderThan: DAY, dryRun: true })).toBe(0);
  expect(displayer.printed).toEqual([
    'old-incomplete  incomplete  40d  "Fix the old bug"',
    'a-question      question    2d   "What does this do?"',
    "2 sessions would be deleted.",
  ]);
});

test("nothing picked is nothing to purge", async () => {
  const { purge, displayer } = setUp();

  expect(await purge([], { olderThan: 100 * DAY, json: true })).toBe(0);
  expect(displayer.printed).toEqual(["Nothing to purge."]);
  expect(displayer.json).toEqual([{ dryRun: false, from: "local", remote: null, sessions: [] }]);
});

test("--from remote deletes on the remote, in both stores, even sessions not here, and leaves the local refs", async () => {
  const { purge, displayer, git } = setUp({ pushed: true });
  git.local.delete(`${BRANCHES}/new-one-shot`);
  const before = sorted(git.local);

  expect(await purge([], { from: "remote", all: true, yes: true })).toBe(0);
  expect(displayer.errors).toEqual([]);
  expect(displayer.printed.at(-1)).toBe("3 sessions deleted.");
  expect(sorted(git.remote)).toEqual([]);
  expect(sorted(git.local)).toEqual(before);
});

test("--from remote with --verdict fetches the records to read the verdicts, and creates no refs here", async () => {
  const { purge, displayer, git, process } = setUp({ pushed: true, here: false });

  expect(await purge([], { from: "remote", verdict: "one-shot", dryRun: true })).toBe(0);
  expect(displayer.printed).toEqual(['new-one-shot  one-shot  0m  "Add a --json flag to show"', "1 session would be deleted."]);
  expect(process.calls.find(({ argv }) => argv[1] === "fetch")).toEqual({
    argv: ["git", "fetch", "--quiet", "--no-write-fetch-head", "--stdin", "origin"],
    cwd: ROOT,
    stdin: `${sorted(git.remote).join("\n")}\n`,
  });
  expect(sorted(git.local)).toEqual([]);
});

test("--from remote without a filter fetches nothing: a session whose records aren't here has no verdict or age", async () => {
  const { purge, displayer, process } = setUp({ pushed: true, here: false });

  expect(await purge(["old-incomplete"], { from: "remote", dryRun: true })).toBe(0);
  expect(displayer.printed).toEqual(["old-incomplete  ?  ?", "1 session would be deleted."]);
  expect(process.calls.some(({ argv }) => argv[1] === "fetch")).toBe(false);
});

test("--from all deletes the session here and on the remote", async () => {
  const { purge, displayer, git } = setUp({ pushed: true });

  expect(await purge(["a-question"], { from: "all", yes: true })).toBe(0);
  expect(displayer.printed.at(-1)).toBe("1 session deleted.");
  const others = [`${BRANCHES}/new-one-shot`, `${REFS}/old-incomplete/start`];
  expect(sorted(git.local)).toEqual(others);
  expect(sorted(git.remote)).toEqual(others);
});

test("--json: the sessions, with their refs in each place", async () => {
  const { purge, displayer } = setUp();

  expect(await purge([], { verdict: "one-shot", dryRun: true, json: true })).toBe(0);
  expect(displayer.printed.at(-1)).toBe("1 session would be deleted.");
  expect(displayer.json).toEqual([
    {
      dryRun: true,
      from: "local",
      remote: null,
      sessions: [
        {
          session: "new-one-shot",
          verdict: "one-shot",
          startedAt: new Date(NOW).toISOString(),
          prompt: "Add a --json flag to show\nand more",
          local: [`${BRANCHES}/new-one-shot`],
          remote: [],
        },
      ],
    },
  ]);
});
