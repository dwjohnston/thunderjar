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
import { branchName, refName } from "../../domain/capture/names.ts";
import type { StartRecord, TurnRecord } from "../../domain/capture/records.ts";
import { appendBranchRecord, readBranch } from "./branch.ts";
import { capturePrompt, captureStop, runHook, runHookFromStdin } from "./capture.ts";
import { event, type Fakes, fakes, NOW, REPO } from "./captureTestSupport.ts";
import { logDir, pendingPath } from "./files.ts";
import { nextTurn, readRecord, writeRecord } from "./git.ts";

const SESSION = "11111111-2222-3333-4444-555555555555";
const PROMPT = 'fix the "quoted" thing & <b>tags</b>\nsecond line';
const TRANSCRIPT = "/transcripts/session.jsonl";
const CLAUDE = { CLAUDECODE: "1", AI_AGENT: "claude-code_2-1-322_harness", CLAUDE_CODE_ENTRYPOINT: "sdk-cli", CLAUDE_EFFORT: "high" };
const LOG = `${logDir(REPO)}/capture.log`;

/** Claude Code's UserPromptSubmit input, through its adapter. */
const promptInput = ({ deps }: Fakes, prompt = PROMPT) => event(deps, { session_id: SESSION, transcript_path: TRANSCRIPT, permission_mode: "auto", prompt });

/** Claude Code's Stop input, through its adapter. */
const stopInput = ({ deps }: Fakes) =>
  event(deps, { session_id: SESSION, transcript_path: TRANSCRIPT, permission_mode: "auto", effort: { level: "high" }, last_assistant_message: "Done." });

/** A repository, and a transcript in which one model has answered. */
const claude = (variables: Record<string, string> = {}) =>
  fakes({ ...CLAUDE, ...variables }, { [TRANSCRIPT]: `${JSON.stringify({ type: "assistant", version: "2.1.300", message: { model: "claude-opus-5-5" } })}\n` });

/** What a capture must leave alone: the branch, where it is, and the working tree. */
const state = ({ repo }: Fakes) => ({ branch: repo.branch, head: repo.resolve("HEAD"), files: { ...repo.files }, branches: repo.refNames("refs/heads/") });

describe("verbose logging", () => {
  test("is off by default", async () => {
    const f = claude();
    await capturePrompt(promptInput(f), f.deps);
    await captureStop(stopInput(f), f.deps);
    expect(await f.deps.fs.exists(LOG)).toBe(false);
  });

  test("logs each step to capture.log with verbose, each line with its time", async () => {
    const f = claude({ THUNDERJAR_CAPTURE_LOG_LEVEL: "verbose" });
    await capturePrompt(promptInput(f), f.deps);
    await captureStop(stopInput(f), f.deps);
    const log = await f.deps.fs.readText(LOG);
    expect(log).toStartWith(`${new Date(NOW).toISOString()} prompt: claude-code session ${SESSION}, cwd ${REPO}\n`);
    expect(log).toContain(`prompt: wrote ${refName(SESSION, "start")}`);
    expect(log).toContain(`stop: wrote ${refName(SESSION, "turn-1")}`);
  });
});

describe("capture off", () => {
  test("writes nothing", async () => {
    const f = claude({ THUNDERJAR_CAPTURE: "0" });
    const before = state(f);

    expect(await capturePrompt(promptInput(f), f.deps)).toEqual({ captured: "nothing" });
    expect(await captureStop(stopInput(f), f.deps)).toEqual({ captured: false });

    expect(f.repo.refNames("refs/thunderjar")).toEqual([]);
    expect(f.deps.process.calls).toEqual([]);
    expect(state(f)).toEqual(before);
  });
});

describe("start", () => {
  test("does nothing outside a git repository", async () => {
    const f = claude();
    expect(await capturePrompt({ ...promptInput(f), cwd: "/elsewhere" }, f.deps)).toEqual({ captured: "nothing" });
    expect(f.repo.refNames("refs/thunderjar")).toEqual([]);
  });

  test("a clean start: not dirty, and the snapshot's tree is HEAD's", async () => {
    const f = claude();
    const before = state(f);
    const result = await capturePrompt(promptInput(f), f.deps);
    if (result.captured !== "start") throw new Error("not captured");

    expect(result.ref).toBe(refName(SESSION, "start"));
    expect(f.repo.typeOf(result.ref)).toBe("tag");
    expect(f.repo.filesAt(result.ref)).toEqual(f.repo.filesAt("HEAD"));
    expect(f.repo.commitAt(result.ref).parents).toEqual([before.head!]);
    expect(f.repo.commitAt(result.ref).author).toBe("Thunderjar capture <capture@thunderjar.invalid>");
    expect(await readRecord<StartRecord>(REPO, result.ref, f.deps)).toEqual({
      schemaVersion: 1,
      kind: "start",
      capturedAt: new Date(NOW).toISOString(),
      prompt: PROMPT,
      agent: {
        harness: "claude-code",
        harnessVersion: "2.1.322",
        harnessSurface: "sdk-cli",
        effort: "high",
        sessionId: SESSION,
        transcriptPath: TRANSCRIPT,
        permissionMode: "auto",
      },
      repository: { root: REPO, branch: "main", headAtStart: before.head!, dirty: false },
    });
    expect(state(f)).toEqual(before);
  });

  test("a dirty start: the snapshot holds the untracked file, and the repository is unchanged", async () => {
    const f = claude();
    f.repo.files = { "README.md": "changed\n", "new.txt": "new" };
    const before = state(f);

    const result = await capturePrompt(promptInput(f), f.deps);
    if (result.captured !== "start") throw new Error("not captured");

    expect(result.record.repository.dirty).toBe(true);
    expect(f.repo.filesAt(result.ref)).toEqual({ "README.md": "changed\n", "new.txt": "new" });
    expect(state(f)).toEqual(before);
  });

  test("stages into a copy of the index, which is deleted afterwards", async () => {
    const f = claude();
    await f.deps.fs.write(`${REPO}/.git/index`, "the index");
    f.deps.random.setBytes(new Uint8Array(16));
    await capturePrompt(promptInput(f), f.deps);

    const copy = `${REPO}/.git/thunderjar/index-00000000-0000-4000-8000-000000000000`;
    const staging = f.deps.process.calls.filter((call) => ["add", "write-tree"].includes(call.argv[1]!));
    expect(staging.map((call) => call.env?.GIT_INDEX_FILE)).toEqual([copy, copy]);
    expect(f.repo.indexTouched).toBe(false);
    expect(await f.deps.fs.exists(copy)).toBe(false);
    expect(await f.deps.fs.readText(`${REPO}/.git/index`)).toBe("the index");
  });

  test("works in a repository with no commits", async () => {
    const f = claude();
    f.repo.refs.clear();
    f.repo.files = { "a.txt": "a" };

    const result = await capturePrompt(promptInput(f), f.deps);
    if (result.captured !== "start") throw new Error("not captured");

    expect(result.record.repository).toMatchObject({ headAtStart: null, dirty: true });
    expect(f.repo.filesAt(result.ref)).toEqual({ "a.txt": "a" });
    expect(f.repo.commitAt(result.ref).parents).toEqual([]);
  });

  test("a later prompt goes to pending.json, with when it was submitted", async () => {
    const f = claude();
    await capturePrompt(promptInput(f), f.deps);
    await f.deps.clock.advance(5000);
    expect(await capturePrompt(promptInput(f, "next"), f.deps)).toEqual({ captured: "pending" });
    const pending = JSON.parse(await f.deps.fs.readText(await pendingPath(REPO, SESSION, f.deps)));
    expect(pending).toEqual({ prompts: [{ text: "next", submittedAt: new Date(NOW + 5000).toISOString() }] });
  });

  test("the harness version: the environment's, else what the harness's CLI prints, else the transcript's", async () => {
    const copilot = fakes();
    copilot.deps.process.on(["copilot", "--version"], { stdout: "GitHub Copilot CLI 1.0.105\n" });
    const fromCli = await capturePrompt(event(copilot.deps, { session_id: "p1", prompt: "hi" }, "copilot"), copilot.deps);
    expect(fromCli).toMatchObject({ record: { agent: { harness: "copilot", harnessVersion: "1.0.105" } } });

    // A CLI that can't be run gives no version, and doesn't fail the hook.
    const missing = fakes();
    expect(await capturePrompt(event(missing.deps, { session_id: "o1", prompt: "hi" }, "opencode"), missing.deps)).toMatchObject({ record: { agent: { harnessVersion: null } } });

    const noAgent = claude({ AI_AGENT: "" });
    expect(await capturePrompt(promptInput(noAgent), noAgent.deps)).toMatchObject({ record: { agent: { harnessVersion: "2.1.300" } } });
  });
});

describe("stop", () => {
  test("does nothing without a start ref", async () => {
    const f = claude();
    expect(await captureStop(stopInput(f), f.deps)).toEqual({ captured: false });
    expect(f.repo.refNames("refs/thunderjar")).toEqual([]);
  });

  test("turn 1 with a commit made in the turn: the snapshot's parent is that commit, which is listed", async () => {
    const f = claude();
    await capturePrompt(promptInput(f), f.deps);
    const made = f.repo.commit("Agent commit", { "committed.txt": "a" });
    f.repo.files["left.txt"] = "b";
    const before = state(f);
    await f.deps.clock.advance(60_000);

    const result = await captureStop(stopInput(f), f.deps);
    if (!result.captured) throw new Error("not captured");

    expect(result.ref).toBe(refName(SESSION, "turn-1"));
    expect(f.repo.commitAt(result.ref).parents).toEqual([made]);
    expect(f.repo.filesAt(result.ref)["left.txt"]).toBe("b");
    expect(await readRecord<TurnRecord>(REPO, result.ref, f.deps)).toEqual({
      schemaVersion: 1,
      kind: "turn",
      capturedAt: new Date(NOW + 60_000).toISOString(),
      turn: 1,
      prompt: null,
      laterPrompts: [],
      agent: {
        harness: "claude-code",
        harnessVersion: "2.1.322",
        harnessSurface: "sdk-cli",
        model: null,
        models: ["claude-opus-5-5"],
        turnId: null,
        effort: "high",
        sessionId: SESSION,
        transcriptPath: TRANSCRIPT,
        permissionMode: "auto",
      },
      repository: { branch: "main", headAtStop: made, agentCommits: [`${made} Agent commit`], leftUncommitted: ["left.txt"], historyRewritten: false },
      lastAssistantMessage: "Done.",
    });
    expect(state(f)).toEqual(before);
  });

  test("turn 2 carries the prompt from pending.json, and the file is gone afterwards", async () => {
    const f = claude();
    await capturePrompt(promptInput(f), f.deps);
    f.repo.commit("First", { "one.txt": "1" });
    await captureStop(stopInput(f), f.deps);
    await capturePrompt(promptInput(f, "now do two"), f.deps);
    f.repo.commit("Second", { "two.txt": "2" });

    const result = await captureStop(stopInput(f), f.deps);
    if (!result.captured) throw new Error("not captured");

    expect(result.record).toMatchObject({ turn: 2, prompt: "now do two", laterPrompts: [] });
    expect(result.record.repository.agentCommits).toEqual([`${f.repo.resolve("HEAD")} Second`]);
    expect(await f.deps.fs.exists(await pendingPath(REPO, SESSION, f.deps))).toBe(false);
    expect(await nextTurn(REPO, SESSION, f.deps)).toBe(3);
  });

  test("a prompt after an interrupt joins the same turn", async () => {
    const f = claude();
    await capturePrompt(promptInput(f), f.deps);
    await capturePrompt(promptInput(f, "actually, also this"), f.deps);

    const result = await captureStop(stopInput(f), f.deps);
    if (!result.captured) throw new Error("not captured");

    expect(result.record).toMatchObject({ turn: 1, prompt: null, laterPrompts: ["actually, also this"] });
  });

  test("a rewritten commit between turns sets historyRewritten", async () => {
    const f = claude();
    await capturePrompt(promptInput(f), f.deps);
    f.repo.commit("First", { "one.txt": "1" });
    expect(await captureStop(stopInput(f), f.deps)).toMatchObject({ record: { repository: { historyRewritten: false } } });

    await capturePrompt(promptInput(f, "reword it"), f.deps);
    f.repo.amend("First, reworded");
    expect(await captureStop(stopInput(f), f.deps)).toMatchObject({ record: { turn: 2, repository: { historyRewritten: true } } });
  });

  test("resetting past the start sets historyRewritten", async () => {
    const f = claude();
    const init = f.repo.resolve("HEAD")!;
    f.repo.commit("Base", { "base.txt": "base" });
    await capturePrompt(promptInput(f), f.deps);
    f.repo.reset(init);

    expect(await captureStop(stopInput(f), f.deps)).toMatchObject({ record: { repository: { historyRewritten: true } } });
  });

  test("a harness that isn't Claude Code: the model its payload names, and no transcript read", async () => {
    const f = fakes();
    await capturePrompt(event(f.deps, { session_id: "ses_1", prompt: "hi", model: "opencode/claude-haiku-5-5" }, "opencode"), f.deps);
    const result = await captureStop(event(f.deps, { session_id: "ses_1", model: "opencode/claude-haiku-5-5" }, "opencode"), f.deps);
    expect(result).toMatchObject({ record: { agent: { harness: "opencode", model: "opencode/claude-haiku-5-5", models: ["opencode/claude-haiku-5-5"], turnId: null } } });
  });
});

describe("writeRecord", () => {
  test("never overwrites an existing ref", async () => {
    const f = claude();
    await capturePrompt(promptInput(f), f.deps);
    const ref = refName(SESSION, "start");
    const original = f.repo.refs.get(ref);

    await expect(writeRecord(REPO, ref, f.repo.resolve("HEAD")!, { other: true }, f.deps)).rejects.toThrow("update-ref");
    expect(f.repo.refs.get(ref)).toBe(original);
  });
});

describe("the branch store", () => {
  const BRANCH = { THUNDERJAR_CAPTURE_STORE: "branch" };

  test("start and 3 turns make a 4-commit chain, each holding its record and snapshot", async () => {
    const f = claude(BRANCH);
    const head = f.repo.resolve("HEAD")!;
    expect(await capturePrompt(promptInput(f, "first"), f.deps)).toMatchObject({ captured: "start", ref: branchName(SESSION) });
    const tips = [f.repo.resolve(branchName(SESSION))!];
    for (let turn = 1; turn <= 3; turn++) {
      if (turn > 1) expect(await capturePrompt(promptInput(f, `prompt ${turn}`), f.deps)).toEqual({ captured: "pending" });
      f.repo.commit(`Turn ${turn}`, { [`file-${turn}.txt`]: String(turn) });
      f.repo.files["uncommitted.txt"] = `left in turn ${turn}`;
      expect(await captureStop(stopInput(f), f.deps)).toMatchObject({ captured: true, ref: branchName(SESSION), record: { turn } });
      tips.push(f.repo.resolve(branchName(SESSION))!);
      // Fast-forward only: the old tip is the new tip's parent.
      expect(f.repo.commitAt(tips[turn]!).parents).toEqual([tips[turn - 1]!]);
    }

    expect(f.repo.refNames("refs/thunderjar")).toEqual([]);
    expect(f.repo.commitAt(tips[0]!).parents).toEqual([]);
    const entries = await readBranch(REPO, SESSION, f.deps);
    expect(entries.map((entry) => entry.kind)).toEqual(["start", "turn-1", "turn-2", "turn-3"]);
    expect(entries.map((entry) => entry.commit)).toEqual(tips);
    expect(f.repo.commitAt(tips[2]!).message).toStartWith(`thunderjar capture: ${SESSION} turn-2\n\n{`);
    expect(f.repo.commitAt(tips[0]!).author).toBe("Thunderjar capture <capture@thunderjar.invalid>");

    expect(entries[0]!.record).toMatchObject({ kind: "start", prompt: "first", repository: { headAtStart: head, dirty: false } });
    expect(entries[0]!.tree).toBe(f.repo.commitAt(head).tree);
    const turns = entries.slice(1).map((entry) => entry.record as TurnRecord);
    expect(turns.map((turn) => [turn.turn, turn.prompt])).toEqual([
      [1, null],
      [2, "prompt 2"],
      [3, "prompt 3"],
    ]);
    for (const [index, turn] of turns.entries()) {
      expect(turn.repository.agentCommits).toHaveLength(1);
      expect(turn.repository.leftUncommitted).toEqual(["uncommitted.txt"]);
      expect(f.repo.filesAt(tips[index + 1]!)).toMatchObject({ "uncommitted.txt": `left in turn ${index + 1}`, [`file-${index + 1}.txt`]: String(index + 1) });
    }
    expect(await f.deps.fs.exists(await pendingPath(REPO, SESSION, f.deps))).toBe(false);
    // The user's branch is left where the turns' own commits put it.
    expect(f.repo.branch).toBe("main");
    expect(f.repo.commitAt("HEAD").message).toBe("Turn 3\n");
  });

  test("a session stays in the store it started in", async () => {
    const f = claude(BRANCH);
    await capturePrompt(promptInput(f, "first"), f.deps);
    f.deps.env.variables.THUNDERJAR_CAPTURE_STORE = "refs";
    await captureStop(stopInput(f), f.deps);
    expect((await readBranch(REPO, SESSION, f.deps)).map((entry) => entry.kind)).toEqual(["start", "turn-1"]);
    expect(f.repo.refNames("refs/thunderjar")).toEqual([]);
  });

  test("never overwrites: a second start on the same branch fails", async () => {
    const f = claude(BRANCH);
    await capturePrompt(promptInput(f, "first"), f.deps);
    const tip = f.repo.resolve(branchName(SESSION));
    const { record, tree } = (await readBranch(REPO, SESSION, f.deps))[0]!;
    await expect(appendBranchRecord(REPO, SESSION, "start", tree, record, f.deps)).rejects.toThrow("update-ref");
    expect(f.repo.resolve(branchName(SESSION))).toBe(tip);
  });

  test("an invalid THUNDERJAR_CAPTURE_STORE writes nothing, and the hook logs it without throwing", async () => {
    const f = claude({ THUNDERJAR_CAPTURE_STORE: "nope" });
    await expect(capturePrompt(promptInput(f, "x"), f.deps)).rejects.toThrow(/THUNDERJAR_CAPTURE_STORE/);
    await runHook("prompt", "claude-code", JSON.stringify({ session_id: SESSION, cwd: REPO, prompt: "x" }), f.deps);
    expect(f.repo.refNames("refs/thunderjar")).toEqual([]);
    expect(f.repo.refNames("refs/heads/thunderjar")).toEqual([]);
    expect(await f.deps.fs.readText(LOG)).toContain('THUNDERJAR_CAPTURE_STORE is "nope"');
  });
});

describe("runHook", () => {
  const input = (session: string) => JSON.stringify({ session_id: session, cwd: REPO, prompt: "hi" });

  test("Claude Code's hooks, run by Copilot CLI, capture nothing", async () => {
    const f = fakes({ COPILOT_CLI_ENABLED_FEATURE_FLAGS: "x" });
    await runHook("prompt", "claude-code", input("from-copilot"), f.deps);
    expect(f.repo.refNames("refs/thunderjar")).toEqual([]);
  });

  test("run by Claude Code, they capture", async () => {
    const f = fakes({ CLAUDECODE: "1" });
    await runHook("prompt", "claude-code", input("from-claude"), f.deps);
    expect(f.repo.refNames("refs/thunderjar")).toEqual(["refs/thunderjar/capture/from-claude/start"]);
  });

  test("THUNDERJAR_CAPTURE=0 switches it off", async () => {
    const f = fakes({ THUNDERJAR_CAPTURE: "0" });
    await runHook("prompt", "opencode", input("s1"), f.deps);
    expect(f.repo.refNames("refs/thunderjar")).toEqual([]);
  });

  test("input that isn't JSON is logged, in the repository the hook runs in, and nothing is thrown", async () => {
    const f = fakes();
    await runHook("prompt", "opencode", "not json", f.deps);
    expect(await f.deps.fs.readText(LOG)).toContain("JSON");
    expect(f.repo.refNames("refs/thunderjar")).toEqual([]);
  });

  test("a later error is added to the log, after what it holds", async () => {
    const f = fakes({}, { [LOG]: "an earlier line\n" });
    await runHook("stop", "opencode", JSON.stringify({ cwd: REPO }), f.deps);
    expect(await f.deps.fs.readText(LOG)).toMatch(/^an earlier line\n\S+ stop: Error: opencode hook input has no session_id/);
  });
});

describe("runHookFromStdin", () => {
  test("reads the hook's JSON from stdin, prints nothing, and sets no exit code", async () => {
    const f = fakes();
    f.deps.io.stdin.type(JSON.stringify({ session_id: "cli-session", cwd: REPO, prompt: "make b" }));
    f.deps.io.stdin.end();
    await runHookFromStdin("prompt", "opencode", f.deps);

    expect(f.repo.refNames("refs/thunderjar")).toEqual(["refs/thunderjar/capture/cli-session/start"]);
    expect(f.deps.io.stdout.text()).toBe("");
    expect(f.deps.io.stderr.text()).toBe("");
    expect(f.deps.displayer.printed).toEqual([]);
  });

  test("does nothing for an unknown harness, or none, without reading stdin", async () => {
    const f = fakes();
    await runHookFromStdin("stop", "nope", f.deps);
    await runHookFromStdin("stop", undefined, f.deps);
    expect(f.deps.process.calls).toEqual([]);
  });
});
