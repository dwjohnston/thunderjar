/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Model: claude-opus-5-5
 * Session Id: session_01LCLeLiDEM5mQ2hbv6fEsGg
 * Supervising engineer: Claude <noreply@anthropic.com>
 *
 *
 * Humans: add your notes here
 *
 *
 */
import { describe, expect, test } from "bun:test";
import { main } from "./check";
import { inScope, violations } from "./rules";

const kinds = (source: string) => violations("src/greet.ts", source).map((v) => v.kind);

describe(violations, () => {
  test("flags the clock, with its line and source", () => {
    expect(violations("src/greet.ts", "const a = 1;\nconst now = Date.now();")).toEqual([
      { path: "src/greet.ts", line: 2, kind: "clock", text: "const now = Date.now();" },
    ]);
  });

  test("flags new Date() but not new Date(value)", () => {
    expect(kinds("const today = new Date();")).toEqual(["clock"]);
    expect(kinds("const birthday = new Date('2000-01-01');")).toEqual([]);
  });

  test("flags a bare setTimeout but not a method call", () => {
    expect(kinds("setTimeout(ring, 1000);")).toEqual(["timers"]);
    expect(kinds("clock.setTimeout(ring, 1000);")).toEqual([]);
  });

  test("flags a bare ulid() but not one from an injected service", () => {
    expect(kinds("const id = ulid();")).toEqual(["random"]);
    expect(kinds("const id = deps.random.ulid();")).toEqual([]);
  });

  test("flags a reference that is never called, e.g. a default argument", () => {
    expect(kinds("function stopwatch(now = Date.now) {}")).toEqual(["clock"]);
    expect(kinds("const roll = Math.random;")).toEqual(["random"]);
  });

  test("flags each kind", () => {
    expect(kinds("const n = Math.random();")).toEqual(["random"]);
    expect(kinds("const home = process.env.HOME;")).toEqual(["env"]);
    expect(kinds("const text = await Bun.file('notes.txt').text();")).toEqual(["filesystem"]);
    expect(kinds('import { readFile } from "node:fs/promises";')).toEqual(["filesystem"]);
    expect(kinds('import { spawn } from "node:child_process";')).toEqual(["process"]);
    expect(kinds("const page = await fetch(url);")).toEqual(["network / db"]);
    expect(kinds("console.log('hello');")).toEqual(["stdio / signals"]);
  });

  test("ignores comments", () => {
    expect(kinds("// reads process.env.HOME\nconst a = 1;")).toEqual([]);
    expect(kinds("/* Date.now() */ const a = 1;")).toEqual([]);
  });

  test("flags $` only where $ is imported from bun", () => {
    expect(kinds('import { $ } from "bun";\nawait $`ls`;')).toEqual(["shell"]);
    expect(kinds("const price = /\\$`/;")).toEqual([]);
    expect(kinds('import { $ } from "bun";\nconst price = /\\$`/;')).toEqual([]);
  });
});

describe(inScope, () => {
  test("checks app code", () => {
    expect(inScope("src/greet.ts")).toBe(true);
    expect(inScope("src/app/Button.tsx")).toBe(true);
  });

  test("skips services, the logger, the composition root and test code", () => {
    for (const path of [
      "src/services/Clock/Clock.ts",
      "src/log/logger.ts",
      "src/main.ts",
      "src/greet.test.ts",
      "src/Button.stories.tsx",
      "src/greet.humans.test.ts",
      "src/testing/helpers.ts",
      "src/a/fixtures/b.ts",
      "src/a/test/b.ts",
      "src/a/greetTestSupport.ts",
      "src/gauntlet/x/index.ts",
      "src/notes.md",
    ]) {
      expect(inScope(path)).toBe(false);
    }
  });
});

describe(main, () => {
  test("passes when only allowlisted files violate", () => {
    const sources = new Map([
      ["src/a.ts", "Date.now();"],
      ["src/b.ts", "const b = 1;"],
    ]);
    expect(main(sources, ["src/a.ts"]).ok).toBe(true);
  });

  test("fails on a file that isn't on the allowlist", () => {
    const result = main(new Map([["src/b.ts", "Date.now();"]]), []);
    expect(result.ok).toBe(false);
    expect(result.newViolations.map((v) => v.path)).toEqual(["src/b.ts"]);
  });

  test("fails on an allowlisted file that no longer violates, or no longer exists", () => {
    const result = main(new Map([["src/a.ts", "const a = 1;"]]), ["src/a.ts", "src/gone.ts"]);
    expect(result.ok).toBe(false);
    expect(result.stale).toEqual(["src/a.ts", "src/gone.ts"]);
  });

  test("fails on an unsorted allowlist", () => {
    const sources = new Map([
      ["src/a.ts", "Date.now();"],
      ["src/b.ts", "Date.now();"],
    ]);
    expect(main(sources, ["src/b.ts", "src/a.ts"]).unsorted).toBe(true);
  });
});
