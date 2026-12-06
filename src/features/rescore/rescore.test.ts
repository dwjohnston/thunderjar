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

// `rescore`, with a project and a run data store in memory. It takes no Docker: it reads stored
// measures only.
import { describe, expect, test } from "bun:test";
import { loadMeasurements } from "../../domain/config/measurements.ts";
import { ConfigError } from "../../domain/config/problems.ts";
import { declareMeasurement } from "../../export/declarations.ts";
import { instruments } from "../../instruments/instruments.ts";
import { FakeClock } from "../../services/Clock/FakeClock.ts";
import { FakeDisplayer } from "../../services/Displayer/FakeDisplayer.ts";
import { FakeEnv } from "../../services/Env/FakeEnv.ts";
import { FakeRunDataStore } from "../../services/RunDataStore/FakeRunDataStore.ts";
import type { ContainerRunRecord, ExecutionRecord, RecordedMeasure } from "../../services/RunDataStore/RunDataStore.ts";
import { type FakeProject, fakeProject, smallProject } from "../../testing/fakeProject.ts";
import { rescore } from "./rescore.ts";

/** Two-harnesses: 2 container runs, 1-1 and 2-1. */
const FIRST = "01M3YGZ4G89AQH8YEY8EM0TWPQ";
/** Another test case of the same task: 1 container run. */
const OTHER = "01M3VF68S54P5EYN5S3T1YGKDJ";
/** When the fake clock says it is: 2026-11-01T00:00:00.000Z. */
const NOW = Date.UTC(2026, 10, 1);

const execution = (executionId: string, testCase: string): ExecutionRecord => ({
  executionId,
  testCase,
  task: "is-prime",
  startedAt: "2026-10-02T00:00:00.000Z",
  finishedAt: "2026-10-02T00:01:00.000Z",
  status: "complete",
  matrix: { shape: [1, 1, 1, 2, 1], permutations: 2, iterations: 1 },
});

const run = (executionId: string, testCase: string, permutation: number, result: Record<string, RecordedMeasure>): ContainerRunRecord => ({
  executionId,
  testCase,
  task: "is-prime",
  permutation,
  permutationHash: String(permutation).repeat(64),
  iteration: 1,
  postrunImage: `thunderjar-postrun:${executionId}-${permutation}-1`,
  ranAt: "2026-10-02T00:00:00.000Z",
  parameters: {
    baseImage: { name: "node20", parameterHash: "a".repeat(64) },
    codeState: { name: "baseline", parameterHash: "b".repeat(64) },
    promptSet: { name: "tidy", parameterHash: "c".repeat(64) },
    harnessModel: { name: "fake-harness/small", parameterHash: "d".repeat(64) },
    initialPrompt: { name: "plain", parameterHash: "e".repeat(64) },
  },
  harnessModel: { harness: "fake-harness", version: "1.0.0", modelId: "small" },
  execution: { startedAt: 1, finishedAt: 2, exitCode: 0, timedOut: false },
  harnessResult: "done",
  result,
});

/** The task's tsIgnoreCount: the lines matching `pattern`, combined by `stat`. */
const tsIgnoreCount = ({ pattern = "@ts-ignore", stat = "mean" as "mean" | "median" } = {}) =>
  declareMeasurement({ instrument: "grep", config: { glob: "**/*.ts", pattern }, metrics: { count: { stat } } });

/** A project whose task, is-prime, has `tsIgnoreCount` and one other measurement. */
function projectWith(count: unknown = tsIgnoreCount()): FakeProject {
  const small = smallProject();
  return fakeProject({
    ...small,
    tasks: {
      "is-prime": {
        ...small.tasks["is-prime"],
        measurements: { tsIgnoreCount: count, isPrimeTsExists: declareMeasurement({ instrument: "fileCreated", config: { glob: "isPrime.ts" }, metrics: { exists: { stat: "rate" } } }) },
      },
    },
  });
}

/**
 * A store of three container runs of is-prime, in two executions, each measured by the
 * measurements of `projectWith()`, as they are there: tsIgnoreCount counted `counts[i]`.
 */
async function measuredStore(counts = [1, 0, 3]): Promise<FakeRunDataStore> {
  const measurements = await loadMeasurements(projectWith(), instruments, projectWith().root, "is-prime");
  const hashOf = (name: string) => measurements.find((m) => m.name === name)!.contentHash;
  const measured = (count: number): Record<string, RecordedMeasure> => ({
    tsIgnoreCount: { instrument: "grep", contentHash: hashOf("tsIgnoreCount"), measuredAt: "2026-10-02T00:01:00.000Z", outcome: { outcome: "measured", data: count } },
    isPrimeTsExists: { instrument: "fileCreated", contentHash: hashOf("isPrimeTsExists"), measuredAt: "2026-10-02T00:01:00.000Z", outcome: { outcome: "measured", data: true } },
  });
  return new FakeRunDataStore({
    executions: [execution(FIRST, "two-harnesses"), execution(OTHER, "is-prime-baseline")],
    containerRuns: [run(FIRST, "two-harnesses", 1, measured(counts[0]!)), run(FIRST, "two-harnesses", 2, measured(counts[1]!)), run(OTHER, "is-prime-baseline", 1, measured(counts[2]!))],
  });
}

const depsOf = (project: FakeProject, runDataStore: FakeRunDataStore) => ({
  fs: project.fs,
  moduleLoader: project.moduleLoader,
  env: FakeEnv({ cwd: project.dir }),
  runDataStore,
  displayer: new FakeDisplayer(),
  clock: new FakeClock(NOW),
});

describe("rescore", () => {
  test("scores every run of the task by its metrics as they are now, when the clock says", async () => {
    const deps = depsOf(projectWith(), await measuredStore());

    const exitCode = await rescore("is-prime", {}, deps);

    expect({ printed: deps.displayer.printed, errors: deps.displayer.errors, json: deps.displayer.json, exitCode }).toEqual({ printed: ["rescored 3 runs"], errors: [], json: [], exitCode: 0 });
    const scores = [...(await deps.runDataStore.scoresOf(FIRST)), ...(await deps.runDataStore.scoresOf(OTHER))];
    expect(scores).toHaveLength(3);
    expect(new Set(scores.map((s) => s.metricsHash)).size).toBe(1);
    expect(scores.map((s) => s.scoredAt)).toEqual(Array(3).fill("2026-11-01T00:00:00.000Z"));
    expect(scores.map((s) => s.values.find((v) => v.measurement === "tsIgnoreCount" && v.metric === "count"))).toMatchObject([
      { outcome: "scored", value: 1 },
      { outcome: "scored", value: 0 },
      { outcome: "scored", value: 3 },
    ]);
    expect(scores[0]!.values.map((v) => `${v.measurement}.${v.metric}`)).toContain("isPrimeTsExists.exists");
  });

  test("a metric edited alone gives the runs a new metrics hash", async () => {
    const runDataStore = await measuredStore();
    await rescore("is-prime", {}, depsOf(projectWith(), runDataStore));
    const [before] = await runDataStore.scoresOf(FIRST);
    const deps = depsOf(projectWith(tsIgnoreCount({ stat: "median" })), runDataStore);

    const exitCode = await rescore("is-prime", {}, deps);

    expect({ printed: deps.displayer.printed, exitCode }).toEqual({ printed: ["rescored 3 runs"], exitCode: 0 });
    const [after] = await runDataStore.scoresOf(FIRST);
    expect(after!.metricsHash).not.toBe(before!.metricsHash);
    const hashOf = (scores: typeof before, measurement: string) => scores!.values.filter((v) => v.measurement === measurement).map((v) => v.metricHash);
    expect(hashOf(after, "isPrimeTsExists")).toEqual(hashOf(before, "isPrimeTsExists"));
    expect(hashOf(after, "tsIgnoreCount")).not.toEqual(hashOf(before, "tsIgnoreCount"));
  });

  test("a measurement edited needs a remeasure: its runs are left as they were, and said why", async () => {
    const runDataStore = await measuredStore();
    await rescore("is-prime", {}, depsOf(projectWith(), runDataStore));
    const before = await runDataStore.scoresOf(FIRST);
    const deps = depsOf(projectWith(tsIgnoreCount({ pattern: "@ts-expect-error" })), runDataStore);

    const exitCode = await rescore("is-prime", {}, deps);

    expect({ printed: deps.displayer.printed, errors: deps.displayer.errors, exitCode }).toEqual({
      printed: ["rescored 0 runs, not 3 (tsIgnoreCount has changed since it was measured)", "Remeasure them with `thunderjar remeasure <test case | execution>`."],
      errors: [],
      exitCode: 0,
    });
    expect(await runDataStore.scoresOf(FIRST)).toEqual(before);
  });

  test("a run never measured isn't rescored, and needs no remeasure said", async () => {
    const runDataStore = await measuredStore();
    await runDataStore.recordContainerRun(run(FIRST, "two-harnesses", 2, {}));
    const deps = depsOf(projectWith(), runDataStore);

    await rescore("is-prime", {}, deps);

    expect(deps.displayer.printed).toEqual(["rescored 2 runs, not 1 (never measured)"]);
  });

  test("runs not rescored for different reasons are counted by reason", async () => {
    const runDataStore = await measuredStore();
    await runDataStore.recordContainerRun(run(FIRST, "two-harnesses", 2, {}));
    const deps = depsOf(projectWith(tsIgnoreCount({ pattern: "@ts-expect-error" })), runDataStore);

    await rescore("is-prime", {}, deps);

    expect(deps.displayer.printed[0]).toBe("rescored 0 runs, not 3 (2 tsIgnoreCount has changed since it was measured, 1 never measured)");
  });

  test("json gives the metrics hash, and each run rescored or not, and why", async () => {
    const deps = depsOf(projectWith(tsIgnoreCount({ pattern: "@ts-expect-error" })), await measuredStore());

    await rescore("is-prime", { json: true }, deps);

    const [json] = deps.displayer.json as [{ metricsHash: string; rescored: unknown[]; notRescored: unknown[] }];
    expect(json.rescored).toEqual([]);
    // The task's metrics hash as it is now, though no run has it.
    expect(json.metricsHash).toMatch(/^[0-9a-f]{64}$/);
    const reason = "tsIgnoreCount has changed since it was measured";
    expect(json.notRescored).toEqual([
      { executionId: OTHER, run: "1-1", reason },
      { executionId: FIRST, run: "1-1", reason },
      { executionId: FIRST, run: "2-1", reason },
    ]);
  });

  test("a task with no runs recorded, or none of that name, is an error", async () => {
    const deps = depsOf(projectWith(), await measuredStore());

    const exitCode = await rescore("wait", {}, deps);

    expect({ printed: deps.displayer.printed, errors: deps.displayer.errors, exitCode }).toEqual({
      printed: [],
      errors: ["No executions of task wait recorded. List the executions with `thunderjar executions`."],
      exitCode: 1,
    });
    expect(deps.runDataStore.scorings).toEqual([]);
  });

  test("a measurement that's wrong is a ConfigError, and nothing is scored", async () => {
    const deps = depsOf(projectWith(tsIgnoreCount({ pattern: "(" })), await measuredStore());

    expect(rescore("is-prime", {}, deps)).rejects.toBeInstanceOf(ConfigError);
    expect(deps.runDataStore.scorings).toEqual([]);
  });
});
