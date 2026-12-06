import { describe, expect, test } from "bun:test";
import { ambientUses, isChecked, unexcepted } from "./lint-ambient";

const kindsOf = (source: string) => ambientUses("src/a.ts", source).map((use) => use.kind);

describe(ambientUses, () => {
  test("flags reads of the clock, randomness, env, files, shell, network and stdio", () => {
    expect(kindsOf("Date.now();")).toEqual(["clock"]);
    expect(kindsOf("new Date();")).toEqual(["clock"]);
    expect(kindsOf("Math.random();")).toEqual(["randomness"]);
    expect(kindsOf("crypto.randomUUID();")).toEqual(["randomness"]);
    expect(kindsOf("process.env.HOME;")).toEqual(["env"]);
    expect(kindsOf("Bun.file('x');")).toEqual(["files"]);
    expect(kindsOf("Bun.spawnSync(['ls']);")).toEqual(["shell"]);
    expect(kindsOf("fetch('https://example.com');")).toEqual(["network"]);
    expect(kindsOf("Bun.serve({});")).toEqual(["network"]);
    expect(kindsOf("process.stdout.write('x');")).toEqual(["stdio"]);
  });

  test("allows a Date with arguments, and injected calls", () => {
    expect(kindsOf("new Date(0);")).toEqual([]);
    expect(kindsOf("clock.now();")).toEqual([]);
    expect(kindsOf("env.variables.HOME;")).toEqual([]);
  });

  test("flags bun's named imports where they are used, by local name", () => {
    expect(kindsOf(`import { $ as shell } from "bun";\nawait shell\`ls\`;`)).toEqual(["shell"]);
    expect(kindsOf(`import { file } from "bun";\nfile("x");`)).toEqual(["files"]);
    expect(kindsOf(`import { file } from "bun";\nconst f = 1;`)).toEqual([]);
  });

  test("flags a bare node module import", () => {
    expect(kindsOf(`import { readFile } from "fs/promises";`)).toEqual(["files"]);
  });

  test("gives the line of each use", () => {
    expect(ambientUses("src/a.ts", "const a = 1;\nconst b = Math.random();").map(({ line }) => line)).toEqual([2]);
  });
});

describe(isChecked, () => {
  test("checks source outside the services, the logger, the entry point and test code", () => {
    expect(isChecked("src/docker/docker.ts")).toBe(true);
    expect(isChecked("src/cli/output.tsx")).toBe(true);
    expect(isChecked("src/services/Clock/Clock.ts")).toBe(false);
    expect(isChecked("src/log/logger.ts")).toBe(false);
    expect(isChecked("src/cli/index.ts")).toBe(false);
    expect(isChecked("src/cli/program.ts")).toBe(true);
    expect(isChecked("src/docker/docker.test.ts")).toBe(false);
    expect(isChecked("src/testing/fakeDocker.ts")).toBe(false);
    expect(isChecked("src/gauntlet/bank/index.ts")).toBe(false);
    expect(isChecked("scripts/lint-ambient.ts")).toBe(false);
  });
});

describe(unexcepted, () => {
  const source = "Date.now();\nMath.random();";

  test("reports every use when the file has no exceptions", () => {
    expect(unexcepted("src/a.ts", source, {}).map(({ kind }) => kind)).toEqual(["clock", "randomness"]);
  });

  test("allows the kinds a file is excepted for, and reports any other", () => {
    expect(unexcepted("src/a.ts", source, { "src/a.ts": ["clock"] }).map(({ kind }) => kind)).toEqual(["randomness"]);
    expect(unexcepted("src/a.ts", source, { "src/a.ts": ["clock", "randomness"] })).toEqual([]);
  });
});
