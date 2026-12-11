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

import { describe, expect, it } from "bun:test";
import { FakeRunDataStore } from "../services/RunDataStore/FakeRunDataStore.ts";
import { viewerSchema } from "../services/RunDataStore/migrations.ts";
import type { ContainerRunRecord, ExecutionRecord, Scoring } from "../services/RunDataStore/RunDataStore.ts";
import { containerRunId } from "./containerRunId.ts";
import { countTasks, executionPage, executionsQuery, storedScoresOf, taskInfo, viewerSchemaOf } from "./viewData.ts";

describe(countTasks, () => {
  it("counts each task, most first, then by name", () => {
    const chores = [{ task: "wash" }, { task: "cook" }, { task: "dry" }, { task: "cook" }];
    expect(countTasks(chores)).toEqual([
      { task: "cook", executions: 2 },
      { task: "dry", executions: 1 },
      { task: "wash", executions: 1 },
    ]);
  });

  it("is empty for no items", () => {
    expect(countTasks([])).toEqual([]);
  });
});

describe(executionsQuery, () => {
  const query = (search: string) => executionsQuery(new URL(`http://host/list${search}`));

  it("is the first page of 25 by default", () => {
    expect(query("")).toEqual({ offset: 0, limit: 25 });
  });

  it("reads offset, limit and task", () => {
    expect(query("?offset=50&limit=10&task=cook")).toEqual({ offset: 50, limit: 10, task: "cook" });
  });

  it("falls back to the default for what isn't a whole number, or is a limit of 0, and caps the limit at 200", () => {
    expect(query("?offset=-1&limit=two")).toEqual({ offset: 0, limit: 25 });
    expect(query("?limit=0")).toEqual({ offset: 0, limit: 25 });
    expect(query("?limit=5000")).toEqual({ offset: 0, limit: 200 });
  });
});

const execution: ExecutionRecord = {
  executionId: "01KAAAAAAAAAAAAAAAAAAAAAAA",
  testCase: "chores",
  task: "chores",
  startedAt: "2026-11-01T02:00:00.000Z",
  status: "complete",
  matrix: { shape: [1, 1, 1, 1, 1], permutations: 1, iterations: 2 },
};

const parameter = { name: "x", parameterHash: "h" };

const run = (iteration: number): ContainerRunRecord => ({
  executionId: execution.executionId,
  testCase: "chores",
  task: "chores",
  permutation: 1,
  permutationHash: "1".repeat(64),
  iteration,
  postrunImage: `postrun-${iteration}`,
  ranAt: "2026-11-01T02:00:00.000Z",
  parameters: { baseImage: parameter, codeState: parameter, promptSet: parameter, harnessModel: parameter, initialPrompt: parameter },
  harnessModel: { harness: "alpha", version: "1.0.0", modelId: "m" },
  execution: { startedAt: 0, finishedAt: 1000, exitCode: 0 },
  harnessResult: "{}",
  result: { dishes: { instrument: "grep", contentHash: "c", measuredAt: "2026-11-01T02:01:00.000Z", outcome: { outcome: "measured", data: 1 } } },
});

/** Scores `scored`'s dishes as washed, under `metricsHash`. */
const scoring = (scored: ContainerRunRecord, metricsHash: string): Scoring => ({
  task: "chores",
  description: "Do the chores.",
  measurements: [],
  metrics: [{ task: "chores", measurement: "dishes", metric: "washed", metricHash: `w-${metricsHash}`, measurementHash: "c", stat: "rate", scoreSource: "<default score>" }],
  runs: [
    {
      containerRunId: containerRunId(scored),
      pass: 1,
      metricsHash,
      scoredAt: "2026-11-02T00:00:00.000Z",
      values: [{ measurement: "dishes", metric: "washed", metricHash: `w-${metricsHash}`, outcome: "scored", value: 1 }],
    },
  ],
});

/** A store of one execution of two runs: the first scored under `before`, the second under `now`, the newer group. */
async function store(): Promise<FakeRunDataStore> {
  const later = { ...execution, executionId: "01KBBBBBBBBBBBBBBBBBBBBBBB" };
  const laterRun = { ...run(1), executionId: later.executionId };
  const made = new FakeRunDataStore({ executions: [execution, later], containerRuns: [run(1), run(2), laterRun] });
  await made.recordScores(scoring(run(1), "before"));
  await made.recordScores(scoring(run(2), "now"));
  await made.recordScores(scoring(laterRun, "now"));
  return made;
}

describe(storedScoresOf, () => {
  it("shows the newest group of the task's runs by default, with the execution's scores", async () => {
    const stored = await storedScoresOf(await store(), execution);

    expect(stored.comparison.shown).toBe("now");
    expect(stored.scores.map((s) => s.metricsHash)).toEqual(["before", "now"]);
  });

  it("shows the group whose metrics hash starts with the one given", async () => {
    expect((await storedScoresOf(await store(), execution, "bef")).comparison.shown).toBe("before");
  });

  it("shows the newest if no group's hash starts with it", async () => {
    expect((await storedScoresOf(await store(), execution, "nope")).comparison.shown).toBe("now");
  });
});

describe(executionPage, () => {
  it("is the execution's summary and its container runs", async () => {
    const page = await executionPage(await store(), execution.executionId);

    expect(page!.summary.execution).toEqual(execution);
    expect(page!.summary.description).toBe("Do the chores.");
    expect(page!.summary.metricsHash).toBe("now");
    expect(page!.containerRuns).toEqual([run(1), run(2)]);
  });

  it("is undefined for an execution the store hasn't", async () => {
    expect(await executionPage(await store(), "nope")).toBeUndefined();
  });
});

describe(taskInfo, () => {
  it("has the task's description, if the store has one", async () => {
    expect(await taskInfo(await store(), "chores")).toEqual({ task: "chores", description: "Do the chores." });
    expect(await taskInfo(await store(), "errands")).toEqual({ task: "errands" });
  });
});

describe(viewerSchemaOf, () => {
  it("is the schema the store's migrations make", () => {
    expect(viewerSchemaOf("shop")).toBe(viewerSchema("shop"));
  });
});
