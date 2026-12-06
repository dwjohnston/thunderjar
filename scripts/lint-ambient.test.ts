import { describe, expect, test } from "bun:test";
import { ambientUses, isChecked, staleExceptions, unlisted } from "./lint-ambient";

const SRC = "src/thing/thing.ts";

describe(ambientUses, () => {
  test("flags each direct use with its category and line", () => {
    const source = [
      "const now = Date.now();",
      "const r = Math.random();",
      "const home = process.env.HOME;",
      "await Bun.file('a').text();",
      "await Bun.$`ls`;",
      "await fetch('https://example.com');",
      "process.stdout.write('hi');",
      "setTimeout(() => {}, 1);",
    ].join("\n");

    expect(ambientUses(SRC, source).map(({ line, category, use }) => ({ line, category, use }))).toEqual([
      { line: 1, category: "clock", use: "Date.now" },
      { line: 2, category: "random", use: "Math.random" },
      { line: 3, category: "env", use: "process.env" },
      { line: 4, category: "fs", use: "Bun.file" },
      { line: 5, category: "shell", use: "Bun.$" },
      { line: 6, category: "network", use: "fetch()" },
      { line: 7, category: "stdio", use: "process.stdout" },
      { line: 8, category: "clock", use: "setTimeout()" },
    ]);
  });

  test("flags a Date with no time, but not one given a time", () => {
    expect(ambientUses(SRC, "const a = new Date();\nconst b = new Date(0);").map((u) => u.line)).toEqual([1]);
  });

  test("flags named imports from bun that reach a category, not type-only ones", () => {
    const source = `import { file, type Glob } from "bun";\nimport type { $ } from "bun";\nimport { z } from "zod";`;
    expect(ambientUses(SRC, source).map(({ category, use }) => ({ category, use }))).toEqual([
      { category: "fs", use: 'import { file } from "bun"' },
    ]);
  });

  test("flags bare-name node built-in imports, not type-only ones", () => {
    const source = `import { readFileSync } from "fs";\nimport type { Stats } from "fs";\nimport { join } from "path";`;
    expect(ambientUses(SRC, source).map(({ line, category }) => ({ line, category }))).toEqual([{ line: 1, category: "fs" }]);
  });

  test("counts lines in bytes, so a multi-byte character before a use does not shift the line", () => {
    const source = `const s = "é€😀";\nconst now = Date.now();`;
    expect(ambientUses(SRC, source).map((u) => u.line)).toEqual([2]);
  });

  test("allows the injected service, which is a method on a parameter, not the global", () => {
    const source = `export function age(clock: { now(): number }) {\n  return clock.now();\n}\nconst d = new Date(clock.now());`;
    expect(ambientUses(SRC, source)).toEqual([]);
  });

  test("allows the same names in a file outside the rule", () => {
    expect(ambientUses("src/services/Clock/Clock.ts", "Date.now();")).toEqual([]);
    expect(ambientUses("src/log/logger.ts", "process.env.X;")).toEqual([]);
    expect(ambientUses("src/cli/index.ts", "process.argv;")).toEqual([]);
    expect(ambientUses("src/thing/thing.test.ts", "Date.now();")).toEqual([]);
    expect(ambientUses("src/testing/fakeDocker.ts", "Date.now();")).toEqual([]);
    expect(ambientUses("src/gauntlet/bank/x.ts", "Date.now();")).toEqual([]);
  });
});

describe(isChecked, () => {
  test("checks TypeScript under src/, outside the exempt paths", () => {
    expect(isChecked("src/cli/program.ts")).toBe(true);
    expect(isChecked("src/cli/commands/view/app/main.tsx")).toBe(true);
    expect(isChecked("src/cli/index.ts")).toBe(false);
    expect(isChecked("src/cli/index.test.ts")).toBe(false);
    expect(isChecked("scripts/lint-ambient.ts")).toBe(false);
    expect(isChecked("src/README.md")).toBe(false);
  });
});

describe("exceptions", () => {
  const uses = [
    { path: "src/a.ts", line: 1, category: "clock" as const, use: "Date.now" },
    { path: "src/a.ts", line: 2, category: "env" as const, use: "process.env" },
  ];

  test("an exception lists a file and category, so a use of a listed category passes", () => {
    expect(unlisted(uses, { "src/a.ts": ["clock", "env"] })).toEqual([]);
  });

  test("a use of a category the file does not list is reported", () => {
    expect(unlisted(uses, { "src/a.ts": ["clock"] })).toEqual([uses[1]!]);
    expect(unlisted(uses, {})).toEqual(uses);
  });

  test("an exception with no matching use is stale", () => {
    expect(staleExceptions(uses, { "src/a.ts": ["clock", "random"], "src/b.ts": ["fs"] })).toEqual([
      { path: "src/a.ts", category: "random" },
      { path: "src/b.ts", category: "fs" },
    ]);
  });
});
