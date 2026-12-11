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

import { expect, test } from "bun:test";
import { modelsOf, parseTranscript, versionOf } from "./transcript.ts";

const line = (model: string, version: string) => JSON.stringify({ type: "assistant", version, message: { model } });

test("parseTranscript reads a line each, and leaves out a partly written last one", () => {
  const entries = parseTranscript(`${line("a", "1.0.0")}\n\n${line("b", "1.0.1")}\n{"type":"assis`);
  expect(entries).toHaveLength(2);
  expect(versionOf(entries)).toBe("1.0.1");
});

test("modelsOf lists each model that answered once, in order of first use", () => {
  const entries = parseTranscript([line("a", "1"), line("<synthetic>", "1"), line("b", "1"), line("a", "1"), JSON.stringify({ type: "user" })].join("\n"));
  expect(modelsOf(entries)).toEqual(["a", "b"]);
});

test("versionOf is null without a version", () => {
  expect(versionOf([{ type: "user" }])).toBeNull();
});
