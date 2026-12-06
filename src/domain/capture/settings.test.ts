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
import { captureEnabled, configuredStore, verboseLogging } from "./settings.ts";

describe("captureEnabled", () => {
  test("is on unless switched off", () => {
    expect(captureEnabled({})).toBe(true);
    expect(captureEnabled({ THUNDERJAR_CAPTURE: "1" })).toBe(true);
    expect(captureEnabled({ THUNDERJAR_CAPTURE: "" })).toBe(true);
  });

  test("is off for 0 and false", () => {
    expect(captureEnabled({ THUNDERJAR_CAPTURE: "0" })).toBe(false);
    expect(captureEnabled({ THUNDERJAR_CAPTURE: "false" })).toBe(false);
  });
});

describe("configuredStore", () => {
  test("is refs by default, and branch in a Claude Code cloud session", () => {
    expect(configuredStore({})).toBe("refs");
    expect(configuredStore({ CLAUDE_CODE_REMOTE: "false" })).toBe("refs");
    expect(configuredStore({ CLAUDE_CODE_REMOTE: "true" })).toBe("branch");
  });

  test("THUNDERJAR_CAPTURE_STORE wins either way", () => {
    expect(configuredStore({ THUNDERJAR_CAPTURE_STORE: "branch" })).toBe("branch");
    expect(configuredStore({ THUNDERJAR_CAPTURE_STORE: " Refs ", CLAUDE_CODE_REMOTE: "true" })).toBe("refs");
    expect(configuredStore({ THUNDERJAR_CAPTURE_STORE: "", CLAUDE_CODE_REMOTE: "true" })).toBe("branch");
  });

  test("throws for anything else", () => {
    expect(() => configuredStore({ THUNDERJAR_CAPTURE_STORE: "tags" })).toThrow(/THUNDERJAR_CAPTURE_STORE is "tags": use refs or branch/);
  });
});

test("verboseLogging is on only for verbose", () => {
  expect(verboseLogging({})).toBe(false);
  expect(verboseLogging({ THUNDERJAR_CAPTURE_LOG_LEVEL: " Verbose " })).toBe(true);
});
