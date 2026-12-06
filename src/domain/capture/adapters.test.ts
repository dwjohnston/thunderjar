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
import { ADAPTERS, isHarness, parseCliVersion } from "./adapters.ts";

// A payload of each harness's hook, for each event, as it passes it on stdin.
const PAYLOADS = {
  "claude-code": {
    prompt: { session_id: "c1", transcript_path: "/t.jsonl", cwd: "/r", permission_mode: "auto", hook_event_name: "UserPromptSubmit", prompt: "hi" },
    stop: { session_id: "c1", transcript_path: "/t.jsonl", cwd: "/r", permission_mode: "auto", hook_event_name: "Stop", effort: { level: "max" }, last_assistant_message: "Done." },
  },
  copilot: {
    prompt: { session_id: "p1", cwd: "/r", hook_event_name: "UserPromptSubmit", prompt: "hi" },
    stop: { session_id: "p1", cwd: "/r", hook_event_name: "Stop", transcript_path: "/p.jsonl" },
  },
  opencode: {
    prompt: { session_id: "ses_1", cwd: "/r", prompt: "hi", model: "opencode/claude-haiku-5-5" },
  },
};

const CLAUDE_ENV = { CLAUDECODE: "1", AI_AGENT: "claude-code_2-1-322_harness", CLAUDE_CODE_ENTRYPOINT: "cli", CLAUDE_EFFORT: "high" };

describe("adapters", () => {
  test("claude-code: version, surface and effort from the environment; the payload's effort wins", () => {
    expect(ADAPTERS["claude-code"].toEvent(PAYLOADS["claude-code"].prompt, CLAUDE_ENV, "/here")).toEqual({
      harness: "claude-code",
      sessionId: "c1",
      cwd: "/r",
      prompt: "hi",
      transcriptPath: "/t.jsonl",
      permissionMode: "auto",
      harnessVersion: "2.1.322",
      harnessSurface: "cli",
      effort: "high",
    });
    expect(ADAPTERS["claude-code"].toEvent(PAYLOADS["claude-code"].stop, CLAUDE_ENV, "/here")).toMatchObject({ effort: "max", lastAssistantMessage: "Done." });
  });

  test("copilot: no model, and the transcript path from Stop", () => {
    expect(ADAPTERS.copilot.toEvent(PAYLOADS.copilot.prompt, {}, "/here")).toEqual({ harness: "copilot", sessionId: "p1", cwd: "/r", prompt: "hi" });
    expect(ADAPTERS.copilot.toEvent(PAYLOADS.copilot.stop, {}, "/here")).toEqual({ harness: "copilot", sessionId: "p1", cwd: "/r", transcriptPath: "/p.jsonl" });
  });

  test("opencode: the model the plugin passes", () => {
    expect(ADAPTERS.opencode.toEvent(PAYLOADS.opencode.prompt, {}, "/here")).toEqual({
      harness: "opencode",
      sessionId: "ses_1",
      cwd: "/r",
      prompt: "hi",
      model: "opencode/claude-haiku-5-5",
    });
  });

  test("a payload that names no folder gets the one the hook runs in", () => {
    expect(ADAPTERS.opencode.toEvent({ session_id: "ses_1" }, {}, "/here").cwd).toBe("/here");
  });

  test("a payload without a session ID is refused", () => {
    expect(() => ADAPTERS.opencode.toEvent({ cwd: "/r" }, {}, "/here")).toThrow("no session_id");
  });

  test("claude-code runs only under Claude Code", () => {
    expect(ADAPTERS["claude-code"].runningUnder({ CLAUDECODE: "1" })).toBe(true);
    expect(ADAPTERS["claude-code"].runningUnder({})).toBe(false);
  });

  test("only Copilot CLI and OpenCode are asked for their version", () => {
    expect(ADAPTERS["claude-code"].versionCommand).toBeNull();
    expect(ADAPTERS.copilot.versionCommand).toEqual(["copilot", "--version"]);
    expect(ADAPTERS.opencode.versionCommand).toEqual(["opencode", "--version"]);
  });
});

test("parseCliVersion finds the version in what a CLI prints", () => {
  expect(parseCliVersion("GitHub Copilot CLI 1.0.105\n")).toBe("1.0.105");
  expect(parseCliVersion("1.19.5-beta.2")).toBe("1.19.5-beta.2");
  expect(parseCliVersion("no version here")).toBeNull();
});

test("isHarness knows the three harnesses", () => {
  expect(isHarness("copilot")).toBe(true);
  expect(isHarness("nope")).toBe(false);
});
