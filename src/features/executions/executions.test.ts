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
import { FakeDisplayer } from "../../services/Displayer/FakeDisplayer.ts";
import { FakeEnv } from "../../services/Env/FakeEnv.ts";
import { FakeRunDataStore } from "../../services/RunDataStore/FakeRunDataStore.ts";
import { type ExecutionRecord, RunDataStoreError } from "../../services/RunDataStore/RunDataStore.ts";
import { executions } from "./executions.ts";

/** Four executions, oldest first: ULIDs sort by time. */
const RECORDED: ExecutionRecord[] = [
  {
    executionId: "01KA0000000000000000000001",
    testCase: "is-prime-baseline",
    task: "is-prime",
    startedAt: "2026-10-01T10:12:04.517Z",
    finishedAt: "2026-10-01T10:42:01.717Z",
    status: "complete",
    matrix: { shape: [1, 1, 2, 2, 2], permutations: 8, iterations: 5 },
  },
  { executionId: "01KA0000000000000000000002", testCase: "two-harnesses", task: "is-prime", startedAt: "2026-10-02T14:40:00.000Z", status: "failed", matrix: { shape: [1, 1, 1, 2, 1], permutations: 2, iterations: 1 } },
  { executionId: "01KA0000000000000000000003", testCase: "example", task: "is-prime", startedAt: "2026-10-03T09:05:00.000Z", status: "running", matrix: { shape: [1, 1, 1, 1, 1], permutations: 1, iterations: 1 } },
  { executionId: "01KA0000000000000000000004", testCase: "two-harnesses", task: "is-prime", startedAt: "2026-10-04T08:30:00.000Z", status: "failed", matrix: { shape: [1, 1, 1, 2, 1], permutations: 2, iterations: 1 } },
];

const fakes = (recorded: ExecutionRecord[] = RECORDED) => ({ runDataStore: new FakeRunDataStore({ executions: recorded }), displayer: new FakeDisplayer(), env: FakeEnv({ cwd: "/project" }) });

describe(executions, () => {
  test("every execution, newest first, with its test case, when it started, its matrix and its status", async () => {
    const deps = fakes();

    expect(await executions({}, deps)).toBe(0);
    expect(deps.displayer.printed).toEqual([
      [
        "01KA0000000000000000000004  two-harnesses      2026-10-04 08:30  2 permutations × 1 iteration   failed",
        "01KA0000000000000000000003  example            2026-10-03 09:05  1 permutation × 1 iteration    running",
        "01KA0000000000000000000002  two-harnesses      2026-10-02 14:40  2 permutations × 1 iteration   failed",
        "01KA0000000000000000000001  is-prime-baseline  2026-10-01 10:12  8 permutations × 5 iterations  complete",
      ].join("\n"),
    ]);
    expect(deps.displayer.errors).toEqual([]);
  });

  test("of a test case: only that test case's executions", async () => {
    const deps = fakes();

    expect(await executions({ testCase: "two-harnesses" }, deps)).toBe(0);
    expect(deps.displayer.printed).toEqual([
      "01KA0000000000000000000004  two-harnesses  2026-10-04 08:30  2 permutations × 1 iteration  failed\n01KA0000000000000000000002  two-harnesses  2026-10-02 14:40  2 permutations × 1 iteration  failed",
    ]);
  });

  test("of a test case with nothing recorded says so", async () => {
    const deps = fakes();

    expect(await executions({ testCase: "nope" }, deps)).toBe(0);
    expect(deps.displayer.printed).toEqual(["No executions of nope recorded."]);
  });

  test("an empty store says none are recorded", async () => {
    const deps = fakes([]);

    expect(await executions({}, deps)).toBe(0);
    expect(deps.displayer.printed).toEqual(["No executions recorded."]);
  });

  test("a store that can't be read is an error naming it, relative to the working directory", async () => {
    const deps = fakes();
    deps.runDataStore.failure = new RunDataStoreError("/project/.thunderjar/.data/runs.sqlite", "file is not a database");

    expect(await executions({}, deps)).toBe(1);
    expect(deps.displayer.errors).toEqual(["Can't read .thunderjar/.data/runs.sqlite: file is not a database"]);
    expect(deps.displayer.printed).toEqual([]);
  });

  describe("as JSON", () => {
    test("prints the executions as an array of their records, newest first, and nothing else", async () => {
      const deps = fakes();

      expect(await executions({ json: true }, deps)).toBe(0);
      expect(deps.displayer.json).toEqual([RECORDED.toReversed()]);
      expect(deps.displayer.printed).toEqual([]);
    });

    test("of one test case, only its executions", async () => {
      const deps = fakes();
      await executions({ testCase: "example", json: true }, deps);

      expect(deps.displayer.json).toEqual([[RECORDED[2]!]]);
    });

    test("with none recorded, an empty array", async () => {
      const deps = fakes([]);
      await executions({ json: true }, deps);

      expect(deps.displayer.json).toEqual([[]]);
    });
  });
});
