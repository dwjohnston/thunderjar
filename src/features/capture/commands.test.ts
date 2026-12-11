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

import { describe, expect, test } from "bun:test";
import { type Capture, listCaptures } from "../../domain/capture/captures.ts";
import { branchName, refName } from "../../domain/capture/names.ts";
import type { StartRecord, TurnRecord } from "../../domain/capture/records.ts";
import { FakeProcess } from "../../services/Process/FakeProcess.ts";
import { appendBranchRecord, importBranches, readBranch } from "./branch.ts";
import { type Fakes, fakes, NOW, REPO, session } from "./captureTestSupport.ts";
import { importCommand, listCommand, localStores, showCommand, transferCommand } from "./commands.ts";
import { readRecord } from "./git.ts";

const REFS = { THUNDERJAR_CAPTURE_STORE: "refs" };
const BRANCH = { THUNDERJAR_CAPTURE_STORE: "branch" };

/** Work for a turn: commits a file of its own. */
function changes(f: Fakes) {
  let files = 0;
  return () => void f.repo.commit(`Change ${++files}`, { [`file-${files}.txt`]: String(files) });
}
const nothing = () => {};

/** Writes later sessions into the other store. */
const useStore = (f: Fakes, store: "refs" | "branch") => (f.deps.env.variables.THUNDERJAR_CAPTURE_STORE = store);

/** The fakes, with the command run in a folder that is in no repository. */
function outside() {
  const f = fakes();
  f.deps.env.cwd = "/elsewhere";
  return f;
}

describe("listCommand", () => {
  test("gives each capture its verdict", async () => {
    const f = fakes(REFS);
    const change = changes(f);
    await session(f, "incomplete", []);
    await session(f, "question", [nothing, nothing]);
    await session(f, "one-shot", [change]);
    await session(f, "few-shot", [change, change, change]);
    await session(f, "conversation", [change, change, change, change]);
    await session(f, "rewritten", [change, () => void f.repo.amend("reworded")]);

    expect(await listCommand({ json: true }, f.deps)).toBe(0);
    const captures = f.deps.displayer.json[0] as Capture[];
    expect(captures.map((capture) => [capture.session, capture.verdict, capture.turns])).toEqual([
      ["incomplete", "incomplete", 0],
      ["question", "question", 2],
      ["one-shot", "one-shot", 1],
      ["few-shot", "few-shot", 3],
      ["conversation", "conversation", 4],
      ["rewritten", "rewritten", 2],
    ]);
    expect(f.deps.displayer.printed).toEqual([]);
  });

  test("prints a table: when it started, the harness, verdict, turns, session and prompt", async () => {
    const f = fakes(REFS);
    await session(f, "cli-session", [changes(f)], "opencode");

    expect(await listCommand({}, f.deps)).toBe(0);
    expect(f.deps.displayer.printed).toEqual([
      ["Started           Harness   Verdict   Turns  Session      Prompt", "2026-03-04 05:06  opencode  one-shot  1      cli-session  first prompt of cli-session"].join("\n"),
    ]);
    expect(f.deps.displayer.json).toEqual([]);
  });

  test("says how to turn capture on when there are no captures", async () => {
    const f = fakes();
    expect(await listCommand({}, f.deps)).toBe(0);
    expect(f.deps.displayer.printed).toEqual(["No captures. Turn capture on with `thunderjar capture install --harness <harness>`."]);
    expect(await listCaptures(f.deps, REPO)).toEqual([]);
  });

  test("reads both stores, and merges a session that is in both", async () => {
    const f = fakes(REFS);
    const change = changes(f);
    await session(f, "in-refs", [change]);
    useStore(f, "branch");
    await session(f, "on-branch", [change, change]);

    const captures = await listCaptures(f.deps, REPO);
    expect(captures.map((capture) => [capture.session, capture.verdict, capture.turns, capture.stores])).toEqual([
      ["in-refs", "one-shot", 1, ["refs"]],
      ["on-branch", "few-shot", 2, ["branch"]],
    ]);
    const onBranch = captures[1]!;
    expect(onBranch.prompt).toBe("first prompt of on-branch");
    expect(onBranch.startedAt).toBe(new Date(NOW + 2000).toISOString());
    expect(onBranch.lastTree).toBe((await readBranch(REPO, "on-branch", f.deps))[2]!.tree);

    await importBranches(REPO, f.deps);
    const merged = await listCaptures(f.deps, REPO);
    expect(merged.map((capture) => [capture.session, capture.turns, capture.stores])).toEqual([
      ["in-refs", 1, ["refs"]],
      ["on-branch", 2, ["refs", "branch"]],
    ]);
    expect(merged[1]!.turnRecords).toEqual(onBranch.turnRecords);
    expect(merged[1]!.lastTree).toBe(onBranch.lastTree);
  });

  test("fails outside a git repository", async () => {
    const f = outside();
    expect(await listCommand({}, f.deps)).toBe(1);
    expect(f.deps.displayer.errors).toEqual(["Not in a git repository: captures are kept in one."]);
  });
});

describe("showCommand", () => {
  test("prints a header, then each record's subject and JSON", async () => {
    const f = fakes(REFS);
    await session(f, "s1", [changes(f)], "opencode");

    expect(await showCommand("s1", {}, f.deps)).toBe(0);
    const [text] = f.deps.displayer.printed;
    expect(text).toStartWith("Session: s1\nStore: refs\nFetch: git fetch origin 'refs/thunderjar/capture/s1/*:refs/thunderjar/capture/s1/*'\n\nthunderjar capture: s1 start\n{");
    expect(text).toContain('"prompt": "first prompt of s1"');
    expect(text).toContain("\n\nthunderjar capture: s1 turn-1\n{");
  });

  test("--json, from the branch store, whatever THUNDERJAR_CAPTURE_STORE says", async () => {
    const f = fakes(BRANCH);
    await session(f, "s1", [changes(f)], "opencode");
    useStore(f, "refs");

    expect(await showCommand("s1", { json: true }, f.deps)).toBe(0);
    expect(f.deps.displayer.json[0]).toMatchObject({
      session: "s1",
      store: "branch",
      records: [
        { subject: "thunderjar capture: s1 start", record: { prompt: "first prompt of s1" } },
        { subject: "thunderjar capture: s1 turn-1", record: { agent: { harness: "opencode" } } },
      ],
    });
    await showCommand("s1", {}, f.deps);
    expect(f.deps.displayer.printed[0]).toContain("Fetch: git fetch origin refs/heads/thunderjar/capture/s1:refs/heads/thunderjar/capture/s1");
  });

  test.each(["nope", "../bad"])("fails for %p, a session it can't find", async (id) => {
    const f = fakes();
    expect(await showCommand(id, {}, f.deps)).toBe(1);
    expect(f.deps.displayer.errors).toEqual([`No capture of session ${id}. \`thunderjar capture list\` shows the captures, and \`thunderjar capture pull\` fetches them.`]);
    expect(f.deps.displayer.printed).toEqual([]);
  });
});

describe("transferCommand", () => {
  const BOTH = "refs/thunderjar/capture/*:refs/thunderjar/capture/* refs/heads/thunderjar/capture/*:refs/heads/thunderjar/capture/*";

  test("--dry-run prints the git command, for the stores that have captures, and runs nothing", async () => {
    const f = fakes(BRANCH);
    expect(await transferCommand({ remote: "origin", fetch: false, dryRun: true }, f.deps)).toBe(0);
    expect(await transferCommand({ remote: "upstream", fetch: true, dryRun: true }, f.deps)).toBe(0);
    expect(await localStores(REPO, f.deps)).toEqual([]);
    await session(f, "b", [nothing]);
    expect(await localStores(REPO, f.deps)).toEqual(["branch"]);
    expect(await transferCommand({ remote: "origin", fetch: false, dryRun: true }, f.deps)).toBe(0);
    useStore(f, "refs");
    await session(f, "r", [nothing]);
    expect(await localStores(REPO, f.deps)).toEqual(["refs", "branch"]);
    expect(await transferCommand({ remote: "origin", fetch: false, dryRun: true }, f.deps)).toBe(0);

    expect(f.deps.displayer.printed).toEqual([
      "No captures to push.",
      `git fetch upstream ${BOTH}`,
      "git push --no-verify origin refs/heads/thunderjar/capture/*:refs/heads/thunderjar/capture/*",
      `git push --no-verify origin ${BOTH}`,
    ]);
    expect(f.repo.remoteCalls).toEqual([]);
  });

  test("pushes only the stores that have captures, and fetches both", async () => {
    const f = fakes(REFS);
    await session(f, "r", [nothing]);

    expect(await transferCommand({ remote: "origin", fetch: false }, f.deps)).toBe(0);
    expect(await transferCommand({ remote: "origin", fetch: true }, f.deps)).toBe(0);
    expect(f.repo.remoteCalls).toEqual([
      ["push", "--no-verify", "origin", "refs/thunderjar/capture/*:refs/thunderjar/capture/*"],
      ["fetch", "origin", ...BOTH.split(" ")],
    ]);
    expect(f.deps.process.calls.at(-1)).toMatchObject({ cwd: REPO });
    expect(f.deps.displayer.printed).toEqual(["Pushed the captures to origin.", "Fetched the captures from origin."]);
  });

  test("with nothing to push, runs no git push", async () => {
    const f = fakes();
    expect(await transferCommand({ remote: "origin", fetch: false }, f.deps)).toBe(0);
    expect(f.deps.displayer.printed).toEqual(["No captures to push."]);
    expect(f.repo.remoteCalls).toEqual([]);
  });

  test("--session pushes one session, from the store it is in, and fails for one with no capture", async () => {
    const f = fakes(BRANCH);
    await session(f, "cli-session", [nothing]);
    expect(await transferCommand({ remote: "origin", fetch: false, dryRun: true, session: "cli-session" }, f.deps)).toBe(0);
    expect(f.deps.displayer.printed).toEqual(["git push --no-verify origin refs/heads/thunderjar/capture/cli-session:refs/heads/thunderjar/capture/cli-session"]);

    expect(await transferCommand({ remote: "origin", fetch: false, session: "nope" }, f.deps)).toBe(1);
    expect(f.deps.displayer.errors).toEqual(["No capture of session nope. `thunderjar capture list` shows the captures."]);
    expect(f.repo.remoteCalls).toEqual([]);
  });

  test("says why git failed, and fails", async () => {
    const f = fakes(REFS);
    await session(f, "r", [nothing]);
    // Ahead of the repository's own script, so this one answers the push.
    const process = new FakeProcess().on((call) => call.argv[1] === "push", { exitCode: 128, stderr: "fatal: 'origin' does not appear to be a git repository\n" }).on(f.repo.matches, f.repo.script);
    const deps = { ...f.deps, process };

    expect(await transferCommand({ remote: "origin", fetch: false }, deps)).toBe(1);
    expect(deps.displayer.errors).toEqual([
      "git push --no-verify origin refs/thunderjar/capture/*:refs/thunderjar/capture/* failed (exit 128): fatal: 'origin' does not appear to be a git repository",
    ]);
    expect(deps.displayer.printed).toEqual([]);
  });

  test("fails outside a git repository", async () => {
    const f = outside();
    expect(await transferCommand({ remote: "origin", fetch: true }, f.deps)).toBe(1);
    expect(f.deps.displayer.errors).toEqual(["Not in a git repository: captures are kept in one."]);
  });
});

describe("importCommand", () => {
  test("copies branch captures into refs, once, and leaves the branch", async () => {
    const f = fakes(BRANCH);
    await session(f, "s1", []);
    const tip = f.repo.resolve(branchName("s1"));

    expect(await importCommand({}, f.deps)).toBe(0);
    expect(f.deps.displayer.printed).toEqual(["imported refs/thunderjar/capture/s1/start", "1 imported, 0 already there."]);
    expect(await importCommand({ json: true }, f.deps)).toBe(0);
    expect(f.deps.displayer.json).toEqual([{ imported: [], skipped: ["refs/thunderjar/capture/s1/start"] }]);
    expect(f.repo.resolve(branchName("s1"))).toBe(tip);
  });

  test("each record becomes a tag on a snapshot whose parent is the HEAD the record names", async () => {
    const f = fakes(BRANCH);
    const change = changes(f);
    await session(f, "s1", [change, change]);
    f.repo.now = "2026-06-01T00:00:00+00:00";
    const entries = await readBranch(REPO, "s1", f.deps);

    const refs = (["start", "turn-1", "turn-2"] as const).map((kind) => refName("s1", kind));
    expect(await importBranches(REPO, f.deps)).toEqual({ imported: refs, skipped: [] });
    for (const [index, ref] of refs.entries()) {
      expect(f.repo.typeOf(ref)).toBe("tag");
      expect(await readRecord(REPO, ref, f.deps)).toEqual(entries[index]!.record);
      expect(f.repo.commitAt(ref).tree).toBe(entries[index]!.tree);
      // Its dates are the branch commit's, not the import's.
      expect(f.repo.commitAt(ref).date).toBe(entries[index]!.committedAt);
    }
    expect(f.repo.commitAt(refs[0]!).parents).toEqual([(await readRecord<StartRecord>(REPO, refs[0]!, f.deps)).repository.headAtStart!]);
    expect(f.repo.commitAt(refs[2]!).parents).toEqual([(await readRecord<TurnRecord>(REPO, refs[2]!, f.deps)).repository.headAtStop!]);

    const tags = refs.map((ref) => f.repo.refs.get(ref));
    expect(await importBranches(REPO, f.deps)).toEqual({ imported: [], skipped: refs });
    expect(refs.map((ref) => f.repo.refs.get(ref))).toEqual(tags);
  });

  test("a record whose HEAD this repository lacks gets a snapshot with no parent", async () => {
    const f = fakes(BRANCH);
    await session(f, "s1", [changes(f)]);
    // As in a clone that fetched only the capture branch: the commit the turn names isn't here.
    const turn = (await readBranch(REPO, "s1", f.deps))[1]!;
    const record = { ...(turn.record as TurnRecord), turn: 2, repository: { ...(turn.record as TurnRecord).repository, headAtStop: "0".repeat(40) } };
    await appendBranchRecord(REPO, "s1", "turn-2", turn.tree, record, f.deps);

    expect((await importBranches(REPO, f.deps)).imported).toHaveLength(3);
    expect(f.repo.commitAt(refName("s1", "turn-1")).parents).toHaveLength(1);
    expect(f.repo.commitAt(refName("s1", "turn-2")).parents).toEqual([]);
  });

  test("fails outside a git repository", async () => {
    const f = outside();
    expect(await importCommand({}, f.deps)).toBe(1);
    expect(f.deps.displayer.errors).toEqual(["Not in a git repository: captures are kept in one."]);
  });
});
