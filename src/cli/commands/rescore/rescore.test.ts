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

// `thunderjar rescore`, through the CLI, on a copy of 0203's project, whose own run data store it
// writes. It needs no Docker: it reads stored measures only.
import { afterEach, describe, expect, test } from "bun:test";
import { sqliteStore } from "../../../store/runDataStore.ts";
import { copyScenarioProject, type ProjectCopy, thunderjar } from "../../../testing/cli.ts";

/** Two-harnesses: 2 container runs, 1-1 and 2-1. */
// The CLI's output has each ULID as <ULID>.
const TWO_HARNESSES = "01m3ygz4g89aqh8yey8em0twpq";
const MEASUREMENTS = ".thunderjar/parameters/tasks/is-prime/measurements";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function project(): Promise<ProjectCopy> {
  const copy = await copyScenarioProject("0203");
  cleanups.push(copy.remove);
  return copy;
}

const store = (copy: ProjectCopy) => sqliteStore(`${copy.dir}/.thunderjar/.data/runs.sqlite`, { project: "fixture-0203" });

/** Rewrites 0203's tsIgnoreCount with `config` and `metrics`, as source text. */
const tsIgnoreCount = (copy: ProjectCopy, { pattern = "@ts-ignore", metrics = `{ count: { stat: "mean" } }` } = {}) =>
  Bun.write(
    `${copy.dir}/${MEASUREMENTS}/tsIgnoreCount.ts`,
    `import { declareMeasurement } from "thunderjar";\n\nexport default declareMeasurement({\n  instrument: "grep",\n  config: { glob: "**/*.ts", pattern: "${pattern}" },\n  metrics: ${metrics},\n});\n`,
  );

describe("rescore", () => {
  test("scores every run of the task by its metrics as they are now, with no container", async () => {
    const copy = await project();

    const { stdout, stderr, exitCode } = await thunderjar(copy.dir, ["rescore", "is-prime"]);

    expect({ stdout, stderr, exitCode }).toEqual({ stdout: "rescored 44 runs\n", stderr: "", exitCode: 0 });
    const scores = await store(copy).scoresOf(TWO_HARNESSES);
    expect(scores).toHaveLength(2);
    expect(new Set(scores.map((s) => s.metricsHash)).size).toBe(1);
    const tsIgnores = scores[0]!.values.find((v) => v.measurement === "tsIgnoreCount" && v.metric === "count");
    expect(tsIgnores).toMatchObject({ outcome: "scored" });
    expect(scores[0]!.values.map((v) => `${v.measurement}.${v.metric}`)).toContain("isPrimeTests.passRate");
  });

  test("a metric edited alone gives the runs a new metrics hash", async () => {
    const copy = await project();
    await thunderjar(copy.dir, ["rescore", "is-prime"]);
    const [before] = await store(copy).scoresOf(TWO_HARNESSES);
    await tsIgnoreCount(copy, { metrics: `{ count: { stat: "median" } }` });

    const { stdout, exitCode } = await thunderjar(copy.dir, ["rescore", "is-prime"]);

    expect({ stdout, exitCode }).toEqual({ stdout: "rescored 44 runs\n", exitCode: 0 });
    const [after] = await store(copy).scoresOf(TWO_HARNESSES);
    expect(after!.metricsHash).not.toBe(before!.metricsHash);
    const hashOf = (scores: typeof before, measurement: string) => scores!.values.filter((v) => v.measurement === measurement).map((v) => v.metricHash);
    expect(hashOf(after, "isPrimeTests")).toEqual(hashOf(before, "isPrimeTests"));
    expect(hashOf(after, "tsIgnoreCount")).not.toEqual(hashOf(before, "tsIgnoreCount"));
  });

  test("a measurement edited needs a remeasure: its runs are left as they were, and said why", async () => {
    const copy = await project();
    await thunderjar(copy.dir, ["rescore", "is-prime"]);
    const before = await store(copy).scoresOf(TWO_HARNESSES);
    await tsIgnoreCount(copy, { pattern: "@ts-expect-error" });

    const { stdout, stderr, exitCode } = await thunderjar(copy.dir, ["rescore", "is-prime"]);

    expect({ stdout, stderr, exitCode }).toEqual({
      stdout: "rescored 0 runs, not 44 (tsIgnoreCount has changed since it was measured)\nRemeasure them with `thunderjar remeasure <test case | execution>`.\n",
      stderr: "",
      exitCode: 0,
    });
    expect(await store(copy).scoresOf(TWO_HARNESSES)).toEqual(before);
  });

  test("--json gives each run rescored or not, and why", async () => {
    const copy = await project();
    await tsIgnoreCount(copy, { pattern: "@ts-expect-error" });

    const { stdout } = await thunderjar(copy.dir, ["rescore", "is-prime", "--json"]);

    const json = JSON.parse(stdout.slice(stdout.indexOf("{"))) as { rescored: unknown[]; notRescored: { executionId: string; run: string; reason: string }[] };
    expect(json.rescored).toEqual([]);
    // The task's metrics hash as it is now, though no run has it.
    expect((json as { metricsHash?: string }).metricsHash).toMatch(/^[0-9a-f]{64}$/);
    expect(json.notRescored).toHaveLength(44);
    expect(json.notRescored).toContainEqual({ executionId: "<ULID>", run: "1-1", reason: "tsIgnoreCount has changed since it was measured" });
  });

  test("a task with no runs recorded, or none of that name, is an error", async () => {
    const copy = await project();

    const { stdout, stderr, exitCode } = await thunderjar(copy.dir, ["rescore", "wait"]);

    expect({ stdout, exitCode }).toEqual({ stdout: "", exitCode: 1 });
    expect(stderr).toContain("No executions of task wait recorded.");
  });
});
