import { describe, expect, test } from "bun:test";
import { ambientUses, check, isLinted } from "./lint-ambient";

const whats = (source: string) => ambientUses("src/a.ts", source).map((use) => use.what);

describe("ambientUses", () => {
  test("flags each kind, with its line", () => {
    const source = [
      "const t = Date.now();",
      "const r = Math.random();",
      "const home = process.env.HOME;",
      'const text = await Bun.file("todo.txt").text();',
      'await fetch("https://example.com");',
      'process.stdout.write("hi");',
      "setTimeout(() => {}, 10);",
    ].join("\n");
    expect(ambientUses("src/a.ts", source)).toEqual([
      { path: "src/a.ts", line: 1, what: "Date.now", kind: "clock" },
      { path: "src/a.ts", line: 2, what: "Math.random", kind: "random" },
      { path: "src/a.ts", line: 3, what: "process.env", kind: "env" },
      { path: "src/a.ts", line: 4, what: "Bun.file", kind: "files" },
      { path: "src/a.ts", line: 5, what: "fetch", kind: "network" },
      { path: "src/a.ts", line: 6, what: "process.stdout", kind: "stdio" },
      { path: "src/a.ts", line: 7, what: "setTimeout", kind: "clock" },
    ]);
  });

  test("flags imports from bun as their Bun.* equivalents", () => {
    expect(whats('import { $, file, type BunFile } from "bun";')).toEqual(["Bun.$", "Bun.file"]);
    expect(whats('import * as bun from "bun";\nbun.spawn(["ls"]);')).toEqual(["Bun.spawn"]);
  });

  test("flags new Date() but not new Date(x)", () => {
    expect(whats('new Date();\nnew Date("2020-01-01");\nnew Date(0);')).toEqual(["new Date()"]);
  });

  test("ignores names the file binds itself", () => {
    expect(whats("function get(fetch) { return fetch('/'); }")).toEqual([]);
    expect(whats("const process = { env: {} };\nprocess.env;")).toEqual([]);
  });

  test("ignores property names, keys, types and injected services", () => {
    expect(whats("clock.setTimeout(f, 1);\nconst o = { fetch: 1 };\nlet t: typeof fetch;\ndeps.process.env;")).toEqual([]);
  });

  test("flags a global passed by shorthand", () => {
    expect(whats("run({ fetch });")).toEqual(["fetch"]);
  });
});

describe("isLinted", () => {
  test("lints src/, except services, the logger, the entry point and test code", () => {
    expect(isLinted("src/cli/program.ts")).toBe(true);
    expect(isLinted("src/services/Clock/Clock.ts")).toBe(false);
    expect(isLinted("src/log/logger.ts")).toBe(false);
    expect(isLinted("src/cli/index.ts")).toBe(false);
    expect(isLinted("src/cli/program.test.ts")).toBe(false);
    expect(isLinted("src/testing/cli.ts")).toBe(false);
    expect(isLinted("scripts/fixture.ts")).toBe(false);
  });
});

describe("check", () => {
  const use = { path: "src/a.ts", line: 1, what: "Date.now", kind: "clock" } as const;

  test("lets through uses the exceptions list", () => {
    expect(check([use], { "src/a.ts": ["Date.now"] })).toEqual({ violations: [], stale: [] });
  });

  test("fails a use the exceptions don't list", () => {
    expect(check([use], { "src/a.ts": ["Math.random"] })).toEqual({ violations: [use], stale: [{ path: "src/a.ts", what: "Math.random" }] });
  });
});
