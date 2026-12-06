/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Model: claude-opus-5-5
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

import { describe, expect, test } from "bun:test";
import type { ContainerRunRecord, ExecutionRecord, RunScores, TaskComparison } from "../services/RunDataStore/RunDataStore.ts";
import { containerRunId } from "./containerRunId.ts";
import { runStanding, summariseExecution } from "./executionSummary.ts";

const execution: ExecutionRecord = {
  executionId: "01KAAAAAAAAAAAAAAAAAAAAAAA",
  testCase: "chores",
  task: "chores",
  startedAt: "2026-11-01T02:00:00.000Z",
  status: "complete",
  matrix: { shape: [1, 1, 1, 1, 1], permutations: 1, iterations: 4 },
};

const parameter = { name: "x", parameterHash: "h" };

/** Iteration `iteration` of permutation 1, its dishes measured, at `collectorsVersion` if given. */
const run = (iteration: number, rest: Partial<ContainerRunRecord> = {}, collectorsVersion?: number): ContainerRunRecord => ({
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
  result: {
    dishes: {
      instrument: "grep",
      contentHash: "c",
      measuredAt: "2026-11-01T02:01:00.000Z",
      outcome: { outcome: "measured", data: 1 },
      ...(collectorsVersion === undefined ? {} : { collectorsVersion }),
    },
  },
  ...rest,
});

const scores = (r: ContainerRunRecord, metricsHash: string, washed: number): RunScores => ({
  containerRunId: containerRunId(r),
  pass: 1,
  metricsHash,
  scoredAt: "2026-11-02T00:00:00.000Z",
  values: [{ measurement: "dishes", metric: "washed", metricHash: "w", outcome: "scored", value: washed }],
});

const comparison: TaskComparison = {
  task: "chores",
  description: "Do the chores.",
  groups: [
    { metricsHash: "now", latestExecutionId: execution.executionId, runs: 2 },
    { metricsHash: "before", latestExecutionId: execution.executionId, runs: 1 },
  ],
  shown: "now",
  metrics: [{ task: "chores", measurement: "dishes", metric: "washed", metricHash: "w", measurementHash: "c", stat: "rate", better: "higher", scoreSource: "<default score>" }],
  collectorsVersions: { alpha: 2 },
};

const PURGE = { purgedAt: "2026-11-03T00:00:00.000Z", from: "daemon" } as const;

describe(summariseExecution, () => {
  const runs = [run(1, {}, 2), run(2, {}, 1), run(3, { postrunPurge: PURGE }, 2), run(4)];
  const stored = { comparison, scores: [scores(runs[0]!, "now", 1), scores(runs[1]!, "now", 0), scores(runs[2]!, "before", 1)] };

  test("the metrics, description and group are the store's, and only the shown group's runs are aggregated", () => {
    const summary = summariseExecution(execution, runs, stored);

    expect(summary.description).toBe("Do the chores.");
    expect(summary.metricsHash).toBe("now");
    expect(summary.groups).toEqual(comparison.groups);
    expect(summary.measurements).toEqual([{ name: "dishes", metrics: [{ name: "washed", stat: "rate", kind: "boolean", better: "higher" }] }]);
    expect(summary.permutations[0]!.measures.dishes!.metrics.washed).toMatchObject({ value: 0.5, applicable: 2 });
  });

  test("a run outside the shown group, or never scored, is outdated, a purged one saying so; its costs and timings still count", () => {
    const [permutation] = summariseExecution(execution, runs, stored).permutations;

    expect(permutation!.outdated).toEqual([
      { run: "1-3", purged: true },
      { run: "1-4", purged: false },
    ]);
    expect(permutation!.durationMs?.of).toBe(4);
    expect(permutation!.purged.map((p) => p.run)).toEqual(["1-3"]);
  });

  test("a run measured with older collectors than its harness's highest, or no version, is listed", () => {
    expect(summariseExecution(execution, runs, stored).permutations[0]!.olderCollectors).toEqual([
      { run: "1-2", collectorsVersion: 1, highest: 2 },
      { run: "1-4", highest: 2 },
    ]);
  });

  test("with no group to show, every measured run is outdated and there are no metrics", () => {
    const summary = summariseExecution(execution, [run(1)], { comparison: { task: "chores", groups: [], metrics: [], collectorsVersions: {} }, scores: [] });

    expect(summary.measurements).toEqual([]);
    expect(summary.permutations[0]!.outdated).toEqual([{ run: "1-1", purged: false }]);
    expect(summary.permutations[0]!.olderCollectors).toEqual([]);
  });
});

describe(runStanding, () => {
  test("a run in the shown group compares; one never measured is neither compared nor outdated", () => {
    const measured = run(1, {}, 2);
    expect(runStanding(measured, scores(measured, "now", 1), comparison)).toEqual({ comparable: true, outdated: false, purged: false });
    expect(runStanding(run(2, { result: {} }), undefined, comparison)).toEqual({ comparable: false, outdated: false, purged: false });
    expect(runStanding(run(3, { postrunPurge: PURGE }), scores(measured, "before", 1), comparison)).toEqual({
      comparable: false,
      outdated: true,
      purged: true,
      olderCollectors: { highest: 2 },
    });
  });
});
