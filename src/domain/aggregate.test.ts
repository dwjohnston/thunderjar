import { describe, expect, test } from "bun:test";
import type { Stat } from "./declarations.ts";
import type { ContainerRunRecord, MetricValue, RecordedOutcome } from "../services/RunDataStore/RunDataStore.ts";
import { type AggregatedMetric, aggregateScored, combine } from "./aggregate.ts";
import { instruments } from "../instruments/instruments.ts";
import { scoreOf } from "./scoreOf.ts";

describe("combine", () => {
  test("booleans, as 1 and 0: rate is the fraction true, count the number true", () => {
    expect(combine("rate", [1, 0, 1, 1])).toBe(0.75);
    expect(combine("count", [1, 0, 1, 1])).toBe(3);
  });

  test("numbers: mean, median, min, max and sum", () => {
    const xs = [3, 1, 2, 10];
    expect(["mean", "median", "min", "max", "sum"].map((stat) => combine(stat as never, xs))).toEqual([4, 2.5, 1, 10, 16]);
    expect(combine("median", [5, 1, 3])).toBe(3);
  });

  test("no scores combine to undefined, never 0", () => {
    expect(combine("count", [])).toBeUndefined();
    expect(combine("sum", [])).toBeUndefined();
  });
});

describe("scoreOf", () => {
  const SHELL = { exitCode: 0, stdout: '{"lines":3}\n', stdoutTruncated: false };

  test("without a score of its own, a metric reads the instrument's default score", () => {
    expect(scoreOf(instruments, "shell", { stat: "rate" }, SHELL)).toEqual({ score: true });
    expect(scoreOf(instruments, "shell", { stat: "rate" }, { ...SHELL, exitCode: 1 })).toEqual({ score: false });
    expect(scoreOf(instruments, "bunTestFile", { stat: "mean" }, { passed: 3, total: 4 })).toEqual({ score: 0.75 });
    expect(scoreOf(instruments, "grep", { stat: "max" }, 2)).toEqual({ score: 2 });
  });

  test("a score of its own reads the value", () => {
    const lines = (v: typeof SHELL) => (JSON.parse(v.stdout) as { lines: number }).lines;
    expect(scoreOf(instruments, "shell", { stat: "median", score: lines as never }, SHELL)).toEqual({ score: 3 });
  });

  test("undefined doesn't apply", () => {
    expect(scoreOf(instruments, "bunTestFile", { stat: "mean" }, { passed: 0, total: 0 })).toEqual({ notApplicable: true });
  });

  test("a score that throws, or isn't a number or boolean of the kind its stat combines, fails, with why", () => {
    const score = (f: (v: never) => unknown) => ({ stat: "mean" as const, score: f });
    expect(scoreOf(instruments, "shell", score((v: typeof SHELL) => JSON.parse(v.stdout.slice(1))), SHELL)).toEqual({
      failed: expect.stringMatching(/^score threw: /),
    });
    expect(scoreOf(instruments, "shell", score((v: typeof SHELL) => v.stdout), SHELL)).toEqual({ failed: 'score returned "{\\"lines\\":3}\\n", not a number, which "mean" combines' });
    expect(scoreOf(instruments, "shell", score(() => true), SHELL)).toEqual({ failed: 'score returned true, not a number, which "mean" combines' });
    expect(scoreOf(instruments, "shell", { stat: "rate", score: () => 1 }, SHELL)).toEqual({ failed: 'score returned 1, not a boolean, which "rate" combines' });
    expect(scoreOf(instruments, "shell", score(() => Number("x")), SHELL)).toEqual({ failed: "score returned NaN" });
  });
});

const measured = (data: unknown): RecordedOutcome => ({ outcome: "measured", data });

/** A container run of permutation 1, iteration `iteration`, with an outcome per measure. */
function run(iteration: number, outcomes: Record<string, RecordedOutcome>): ContainerRunRecord {
  const parameter = { name: "x", parameterHash: "h" };
  return {
    executionId: "e",
    testCase: "t",
    task: "chores",
    permutation: 1,
    permutationHash: "p",
    iteration,
    postrunImage: `thunderjar-postrun:e-1-${iteration}`,
    ranAt: "2026-10-01T10:00:00.000Z",
    parameters: { baseImage: parameter, codeState: parameter, promptSet: parameter, harnessModel: parameter, initialPrompt: parameter },
    harnessModel: { harness: "alpha", version: "1.0.0", model: "m", modelId: "m-1" },
    execution: { startedAt: 0, finishedAt: 1000, exitCode: 0 },
    harnessResult: null,
    result: Object.fromEntries(Object.entries(outcomes).map(([name, outcome]) => [name, { instrument: "grep", contentHash: "c", measuredAt: "2026-10-01T10:00:01.000Z", outcome }])),
  };
}

/** A metric's stored value. */
const value = (measurement: string, metric: string, v: number | "notApplicable" | { errored: string }): MetricValue => ({
  measurement,
  metric,
  metricHash: `${measurement}.${metric}`,
  ...(typeof v === "number" ? { outcome: "scored", value: v } : v === "notApplicable" ? { outcome: "notApplicable" } : { outcome: "errored", message: v.errored }),
});

const DISHES = { name: "dishes", metrics: [{ name: "washed", stat: "rate" as Stat, kind: "boolean" as const }] };
const LAUNDRY = { name: "laundry", metrics: [{ name: "loads", stat: "mean" as Stat, kind: "number" as const, better: "higher" as const }, { name: "most", stat: "max" as Stat, kind: "number" as const }] };

/** An aggregated metric, with nothing left out unless given. */
const metric = (stat: Stat, v: number | undefined, applicable: number, rest: Partial<AggregatedMetric> = {}): AggregatedMetric => ({
  kind: stat === "rate" || stat === "count" ? "boolean" : "number",
  stat,
  value: v,
  applicable,
  notApplicable: 0,
  failed: [],
  ...rest,
});

describe(aggregateScored, () => {
  test("combines each metric's stored values by its stat, in the measurements' order", () => {
    const runs = [run(1, { dishes: measured(true), laundry: measured(1) }), run(2, { dishes: measured(false), laundry: measured(3) })];
    const values = new Map([
      [1, [value("dishes", "washed", 1), value("laundry", "loads", 1), value("laundry", "most", 1)]],
      [2, [value("dishes", "washed", 0), value("laundry", "loads", 3), value("laundry", "most", 3)]],
    ]);

    const { measures, leftOut } = aggregateScored(runs, (r) => values.get(r.iteration)!, [LAUNDRY, DISHES]);

    expect(measures).toEqual({
      laundry: { measured: 2, metrics: { loads: metric("mean", 2, 2, { better: "higher" }), most: metric("max", 3, 2) } },
      dishes: { measured: 2, metrics: { washed: metric("rate", 0.5, 2) } },
    });
    expect(Object.keys(measures)).toEqual(["laundry", "dishes"]);
    expect(leftOut).toEqual([]);
  });

  test("leaves out a run whose measure was skipped or errored, from every metric of it", () => {
    const runs = [run(1, { dishes: measured(true) }), run(2, { dishes: { outcome: "skipped", reason: "no sink" } }), run(3, { dishes: { outcome: "erroredWhileMeasuring", error: { message: "boom" } } })];
    const values = new Map([
      [1, [value("dishes", "washed", 1)]],
      [2, [value("dishes", "washed", "notApplicable")]],
      [3, [value("dishes", "washed", { errored: "boom" })]],
    ]);

    const { measures, leftOut } = aggregateScored(runs, (r) => values.get(r.iteration)!, [DISHES]);

    expect(measures.dishes).toEqual({ measured: 1, metrics: { washed: metric("rate", 1, 1) } });
    expect(leftOut).toEqual([
      { iteration: 2, measurement: "dishes", why: "skipped", reason: "no sink" },
      { iteration: 3, measurement: "dishes", why: "erroredWhileMeasuring", reason: "boom" },
    ]);
  });

  test("leaves a value that doesn't apply, failed, or is missing out of that metric only, and zero-fills nothing", () => {
    const runs = [run(1, { laundry: measured(1) }), run(2, { laundry: measured(0) }), run(3, { laundry: measured(2) })];
    const values = new Map([
      [1, [value("laundry", "loads", 1), value("laundry", "most", 1)]],
      [2, [value("laundry", "loads", "notApplicable")]],
      [3, [value("laundry", "loads", { errored: "score returned NaN" }), value("laundry", "most", 2)]],
    ]);

    const { measures, leftOut } = aggregateScored(runs, (r) => values.get(r.iteration)!, [LAUNDRY]);

    expect(measures.laundry).toEqual({
      measured: 3,
      metrics: {
        loads: metric("mean", 1, 1, { better: "higher", notApplicable: 1, failed: [{ iteration: 3, reason: "score returned NaN" }] }),
        most: metric("max", 2, 2),
      },
    });
    expect(leftOut).toEqual([
      { iteration: 2, measurement: "laundry", metric: "loads", why: "notApplicable" },
      { iteration: 3, measurement: "laundry", metric: "loads", why: "scoreFailed", reason: "score returned NaN" },
      { iteration: 2, measurement: "laundry", metric: "most", why: "notMeasured" },
    ]);
  });

  test("a metric no run has a value for has no value, not 0", () => {
    expect(aggregateScored([], () => [], [DISHES]).measures).toEqual({ dishes: { measured: 0, metrics: { washed: metric("rate", undefined, 0) } } });
  });
});
