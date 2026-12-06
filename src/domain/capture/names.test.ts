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
import { branchName, recordSubject, refName } from "./names.ts";

const SESSION = "11111111-2222-3333-4444-555555555555";

describe("refName", () => {
  test("puts the session under refs/thunderjar/capture", () => {
    expect(refName(SESSION, "start")).toBe(`refs/thunderjar/capture/${SESSION}/start`);
    expect(refName(SESSION, "turn-2")).toBe(`refs/thunderjar/capture/${SESSION}/turn-2`);
  });

  test("refuses session IDs that aren't safe in a ref", () => {
    expect(() => refName("../x", "start")).toThrow();
    expect(() => refName("a b", "start")).toThrow();
    expect(() => refName("a.lock", "start")).toThrow();
  });
});

test("branchName puts the session under refs/heads/thunderjar/capture, and refuses the same IDs", () => {
  expect(branchName("ses_1")).toBe("refs/heads/thunderjar/capture/ses_1");
  expect(() => branchName("../x")).toThrow();
});

test("recordSubject names the session and the record", () => {
  expect(recordSubject("ses_1", "turn-3")).toBe("thunderjar capture: ses_1 turn-3");
});
