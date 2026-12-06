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

// `remeasure`, with a project and a run data store in memory, and a fake Docker whose measurement
// containers hold only the files a test gives their postrun image.
import { describe, expect, test } from "bun:test";
import { ConfigError } from "../../domain/config/problems.ts";
import { declareMeasurement } from "../../export/declarations.ts";
import { FakeClock } from "../../services/Clock/FakeClock.ts";
import { FakeDisplayer } from "../../services/Displayer/FakeDisplayer.ts";
import { DockerContainerError } from "../../services/Docker/dockerCli.ts";
import { FakeDockerService } from "../../services/Docker/FakeDockerService.ts";
import { FakeEnv } from "../../services/Env/FakeEnv.ts";
import { FakeRunDataStore } from "../../services/RunDataStore/FakeRunDataStore.ts";
import type { ContainerRunRecord, ExecutionRecord, RecordedMeasure } from "../../services/RunDataStore/RunDataStore.ts";
import { fakeProject, smallProject } from "../../testing/fakeProject.ts";
import { remeasure } from "./remeasure.ts";

/** Two-harnesses: 2 container runs, 1-1 and 2-1. */
const FIRST = "01M3YGZ4G89AQH8YEY8EM0TWPQ";
/** Two-harnesses again, later: 2 container runs, 1-1 and 2-1. */
const AGAIN = "01M430HGT00W0G80G80M3G2102";
/** Another test case of the same task: 1 container run. */
const OTHER = "01M3VF68S54P5EYN5S3T1YGKDJ";
/** When the fake clock says it is: 2026-11-01T00:00:00.000Z. */
const NOW = Date.UTC(2026, 10, 1);

const postrun = (executionId: string, run: string) => `thunderjar-postrun:${executionId}-${run}`;

const execution = (executionId: string, testCase: string): ExecutionRecord => ({
  executionId,
  testCase,
  task: "is-prime",
  startedAt: "2026-10-02T00:00:00.000Z",
  finishedAt: "2026-10-02T00:01:00.000Z",
  status: "complete",
  matrix: { shape: [1, 1, 1, 2, 1], permutations: 2, iterations: 1 },
});

/** The measure each run has before it's remeasured: of tsIgnoreCount as it was. */
const OLD_MEASURE: RecordedMeasure = { instrument: "grep", contentHash: "0".repeat(64), measuredAt: "2026-10-02T00:01:00.000Z", outcome: { outcome: "measured", data: 1 } };

const run = (executionId: string, testCase: string, permutation: number, more: Partial<ContainerRunRecord> = {}): ContainerRunRecord => ({
  executionId,
  testCase,
  task: "is-prime",
  permutation,
  permutationHash: String(permutation).repeat(64),
  iteration: 1,
  postrunImage: postrun(executionId, `${permutation}-1`),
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
  reply: { outcome: "collected", text: "Done." },
  result: { tsIgnoreCount: OLD_MEASURE },
  ...more,
});

/** Counts the lines matching `pattern` in the workspace's TypeScript files. */
const countLines = (pattern: string) => declareMeasurement({ instrument: "grep", config: { glob: "**/*.ts", pattern }, metrics: { count: { stat: "mean" } } });

/**
 * The services `remeasure` takes: a project whose task has two measurements, a store holding
 * both executions of two-harnesses and one of another test case, and a Docker in which each
 * image of `files` has those files in its workspace, by path, and every other image has none.
 */
function setUp({ files = {}, tsIgnoreCount = countLines("@ts-ignore"), runs = {} }: { files?: Record<string, Record<string, string>>; tsIgnoreCount?: unknown; runs?: Record<string, Partial<ContainerRunRecord>> } = {}) {
  const small = smallProject();
  const project = fakeProject({
    ...small,
    tasks: {
      "is-prime": {
        ...small.tasks["is-prime"],
        measurements: { tsIgnoreCount, isPrimeTsExists: declareMeasurement({ instrument: "fileCreated", config: { glob: "isPrime.ts" }, metrics: { exists: { stat: "rate" } } }) },
      },
    },
  });
  const record = (executionId: string, testCase: string, permutation: number) => run(executionId, testCase, permutation, runs[`${executionId} ${permutation}-1`]);
  const runDataStore = new FakeRunDataStore({
    executions: [execution(FIRST, "two-harnesses"), execution(AGAIN, "two-harnesses"), execution(OTHER, "is-prime-baseline")],
    containerRuns: [record(FIRST, "two-harnesses", 1), record(FIRST, "two-harnesses", 2), record(AGAIN, "two-harnesses", 1), record(AGAIN, "two-harnesses", 2), record(OTHER, "is-prime-baseline", 1)],
  });
  const clock = new FakeClock(NOW);
  const runtimeDocker = new FakeDockerService(clock).onShell(({ image, command }) => {
    const inImage = files[image] ?? {};
    if (command.startsWith("find ")) return { stdout: Object.keys(inImage).map((path) => `./${path}\n`).join("") };
    const read = /^cat -- '(.*)'$/.exec(command);
    if (read) return inImage[read[1]!] === undefined ? { exitCode: 1, stderr: "No such file" } : { stdout: inImage[read[1]!]! };
    return undefined;
  });
  const displayer = new FakeDisplayer();
  return { fs: project.fs, moduleLoader: project.moduleLoader, env: FakeEnv({ cwd: project.dir }), runDataStore, runtimeDocker, displayer, clock };
}

const PURGED = { postrunPurge: { purgedAt: "2026-10-05T00:00:00.000Z", from: "daemon" as const } };
const options = { imagePrefix: "thunderjar" };

describe("remeasure", () => {
  test("an execution: each of its runs is measured again, by the measurements as they are now, and its earlier measures kept beside the new", async () => {
    const deps = setUp({
      files: { [postrun(FIRST, "1-1")]: { "isPrime.ts": "// @ts-expect-error\n// @ts-expect-error\nexport const isPrime = 1;\n" } },
      tsIgnoreCount: countLines("@ts-expect-error"),
    });
    const [before1, before2] = await deps.runDataStore.containerRunsOf(FIRST);

    const exitCode = await remeasure(FIRST, options, deps);

    expect({ printed: deps.displayer.printed, errors: deps.displayer.errors, json: deps.displayer.json, exitCode }).toEqual({ printed: ["remeasured 2 runs"], errors: [], json: [], exitCode: 0 });
    const [after1, after2] = await deps.runDataStore.containerRunsOf(FIRST);
    expect(Object.keys(after1!.result).toSorted()).toEqual(["isPrimeTsExists", "tsIgnoreCount"]);
    expect(after1!.result.tsIgnoreCount).toMatchObject({ instrument: "grep", measuredAt: "2026-11-01T00:00:00.000Z", outcome: { outcome: "measured", data: 2 } });
    expect(after1!.result.tsIgnoreCount!.contentHash).not.toBe(OLD_MEASURE.contentHash);
    expect(after1!.result.isPrimeTsExists!.outcome).toEqual({ outcome: "measured", data: true });
    expect(after2!.result.isPrimeTsExists!.outcome).toEqual({ outcome: "measured", data: false });
    expect(after1!.earlierResults).toEqual([before1!.result]);
    expect(after2!.earlierResults).toEqual([before2!.result]);
    // Everything else about each run is as it was.
    expect({ ...after1, result: before1!.result, earlierResults: undefined }).toEqual({ ...before1!, earlierResults: undefined });
  });

  test("each run is measured in one measurement container, through the runtime's Docker, which pulls a postrun image it doesn't have, and the container is closed after", async () => {
    const deps = setUp();

    await remeasure(FIRST, { imagePrefix: "acme" }, deps);

    const containers = [`acme-run-${FIRST}-1-1-remeasure-1`, `acme-run-${FIRST}-2-1-remeasure-1`];
    expect(deps.runtimeDocker.calls).toEqual([
      "pullingMissing",
      `openShellSession ${postrun(FIRST, "1-1")} ${containers[0]}`,
      "pullingMissing",
      `openShellSession ${postrun(FIRST, "2-1")} ${containers[1]}`,
    ]);
    expect(deps.runtimeDocker.closedSessions).toEqual(containers);
  });

  test("a measurement container is given the run's secret variables by name: its harness's and its test case's", async () => {
    const deps = setUp({ runs: { [`${FIRST} 1-1`]: { harnessEnv: ["API_KEY"], secretEnv: ["TOKEN", "API_KEY"] } } });

    await remeasure(FIRST, options, deps);

    expect([...deps.runtimeDocker.shellEnv.values()]).toEqual([["API_KEY", "TOKEN"], []]);
  });

  test("each run remeasured is scored, at its new pass, when the clock says, and its execution's summary saved", async () => {
    const deps = setUp();

    await remeasure(FIRST, options, deps);

    const scores = await deps.runDataStore.scoresOf(FIRST);
    expect(scores.map((s) => ({ pass: s.pass, scoredAt: s.scoredAt }))).toEqual([
      { pass: 2, scoredAt: "2026-11-01T00:00:00.000Z" },
      { pass: 2, scoredAt: "2026-11-01T00:00:00.000Z" },
    ]);
    expect(scores[0]!.values.map((v) => `${v.measurement}.${v.metric}`).toSorted()).toEqual(["isPrimeTsExists.exists", "tsIgnoreCount.count"]);
    expect([...deps.runDataStore.summaries.keys()]).toEqual([FIRST]);
  });

  test("a test case: the runs of every past execution of it are measured again, oldest first, and no other's", async () => {
    const deps = setUp();

    const exitCode = await remeasure("two-harnesses", options, deps);

    expect({ printed: deps.displayer.printed, errors: deps.displayer.errors, exitCode }).toEqual({ printed: ["remeasured 4 runs"], errors: [], exitCode: 0 });
    for (const id of [FIRST, AGAIN]) expect((await deps.runDataStore.containerRunsOf(id)).map((r) => r.earlierResults?.length)).toEqual([1, 1]);
    expect((await deps.runDataStore.containerRunsOf(OTHER)).filter((r) => r.earlierResults !== undefined)).toEqual([]);
    expect(deps.runtimeDocker.calls.filter((call) => call.startsWith("openShellSession")).map((call) => call.split(" ")[1])).toEqual([
      postrun(FIRST, "1-1"),
      postrun(FIRST, "2-1"),
      postrun(AGAIN, "1-1"),
      postrun(AGAIN, "2-1"),
    ]);
  });

  test("a run whose postrun image was purged is skipped, and listed as skipped", async () => {
    const deps = setUp({ runs: { [`${FIRST} 2-1`]: PURGED } });
    const [, before2] = await deps.runDataStore.containerRunsOf(FIRST);

    const exitCode = await remeasure(FIRST, options, deps);

    expect({ printed: deps.displayer.printed, errors: deps.displayer.errors, exitCode }).toEqual({
      printed: ["remeasured 1 run, skipped 1 (postrun image purged)", `  ${FIRST} 2-1  postrun image purged`],
      errors: [],
      exitCode: 0,
    });
    const [after1, after2] = await deps.runDataStore.containerRunsOf(FIRST);
    expect(after1!.earlierResults).toHaveLength(1);
    expect(after2).toEqual(before2!);
  });

  test("a run whose container never started has no postrun image: it's skipped, and listed as skipped", async () => {
    const deps = setUp({ runs: { [`${FIRST} 2-1`]: { execution: { startedAt: 1, finishedAt: 1, exitCode: null, failedToStart: "no such image" } } } });

    const exitCode = await remeasure(FIRST, options, deps);

    expect({ printed: deps.displayer.printed, exitCode }).toEqual({ printed: ["remeasured 1 run, skipped 1 (never started)", `  ${FIRST} 2-1  never started`], exitCode: 0 });
  });

  test("runs skipped for different reasons are counted by reason", async () => {
    const deps = setUp({
      runs: { [`${FIRST} 1-1`]: PURGED, [`${FIRST} 2-1`]: { execution: { startedAt: 1, finishedAt: 1, exitCode: null, abandoned: "running" } }, [`${AGAIN} 1-1`]: PURGED },
    });

    await remeasure("two-harnesses", options, deps);

    expect(deps.displayer.printed[0]).toBe("remeasured 1 run, skipped 3 (2 postrun image purged, 1 abandoned: no postrun image)");
  });

  test("an execution or test case with nothing recorded is an error, and nothing is measured", async () => {
    const deps = setUp();

    const exitCode = await remeasure("two-harness", options, deps);

    expect({ printed: deps.displayer.printed, errors: deps.displayer.errors, exitCode }).toEqual({
      printed: [],
      errors: ["No execution or test case two-harness recorded. List the executions with `thunderjar executions`."],
      exitCode: 1,
    });
    expect(deps.runtimeDocker.calls).toEqual([]);
  });

  test("a run that can't be measured, its postrun image gone unrecorded, fails alone: the rest are still remeasured", async () => {
    const deps = setUp();
    const gone = `docker: Error response from daemon: No such image: ${postrun(FIRST, "1-1")}`;
    deps.runtimeDocker.failNext("openShellSession", new DockerContainerError(gone));
    const [before1] = await deps.runDataStore.containerRunsOf(FIRST);

    const exitCode = await remeasure(FIRST, options, deps);

    expect({ printed: deps.displayer.printed, errors: deps.displayer.errors, exitCode }).toEqual({
      printed: ["remeasured 1 run, 1 failed"],
      errors: [`Couldn't remeasure ${FIRST} 1-1: ${gone}`],
      exitCode: 1,
    });
    const [after1, after2] = await deps.runDataStore.containerRunsOf(FIRST);
    expect(after1).toEqual(before1!);
    expect(after2!.earlierResults).toHaveLength(1);
    expect((await deps.runDataStore.scoresOf(FIRST)).map((s) => s.pass)).toEqual([2]);
  });

  test("json: the runs remeasured, skipped and failed, as JSON", async () => {
    const deps = setUp({ runs: { [`${FIRST} 1-1`]: PURGED } });
    const gone = `docker: Error response from daemon: No such image: ${postrun(FIRST, "2-1")}`;
    deps.runtimeDocker.failNext("openShellSession", new DockerContainerError(gone));

    const exitCode = await remeasure("two-harnesses", { ...options, json: true }, deps);

    expect(exitCode).toBe(1);
    expect(deps.displayer.json).toEqual([
      {
        remeasured: [
          { executionId: AGAIN, run: "1-1" },
          { executionId: AGAIN, run: "2-1" },
        ],
        skipped: [{ executionId: FIRST, run: "1-1", reason: "postrun image purged" }],
        failed: [{ executionId: FIRST, run: "2-1", error: gone }],
      },
    ]);
  });

  test("a measurement that's wrong is a ConfigError, before anything is measured", async () => {
    const deps = setUp({ tsIgnoreCount: declareMeasurement({ instrument: "grep", config: { glob: "**/*.ts", pattern: "(" }, metrics: { count: { stat: "mean" } } }) });

    expect(remeasure(FIRST, options, deps)).rejects.toBeInstanceOf(ConfigError);
    expect(deps.runtimeDocker.calls).toEqual([]);
  });
});
