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

// The hashes of the issue's table: which edits change a measurement's hash, its metrics' hashes,
// and the complete metrics hash. https://github.com/dwjohnston/thunderjar/issues/368
import { describe, expect, test } from "bun:test";
import type { Metric } from "../export/declarations.ts";
import { measurementHash } from "./config/measurements.ts";
import { completeMetricsHash, metricHash, metricHashes, scoreSource } from "./metricHash.ts";

type Declared = { name: string; instrument: string; version: number; command: string; metrics: Record<string, Metric> };

const todos: Metric = { score: (v: { stdout: string }) => Number(v.stdout.trim()), stat: "mean", better: "lower" };
const anyTodos: Metric = { score: (v: { stdout: string }) => Number(v.stdout.trim()) > 0, stat: "rate", better: "lower" };

const original: Declared = {
  name: "todos",
  instrument: "shell",
  version: 1,
  command: "git grep -c TODO -- src",
  metrics: { todos, anyTodos },
};

/** Every hash of `declared`: its measurement's, each metric's, and the complete metrics hash. */
function hashesOf(declared: Declared) {
  const measurement = measurementHash({ instrument: declared.instrument, version: declared.version, config: { command: declared.command }, files: {} });
  const metrics = metricHashes(measurement, declared.metrics);
  return { measurement, metrics, complete: completeMetricsHash([{ measurement: declared.name, metrics }]) };
}

const before = hashesOf(original);

describe("the hashes, by edit", () => {
  test("fixing todos to ignore blank output changes only todos", () => {
    const after = hashesOf({ ...original, metrics: { ...original.metrics, todos: { ...todos, score: (v: { stdout: string }) => Number(v.stdout.trim() || 0) } } });

    expect(after.measurement).toBe(before.measurement);
    expect(after.metrics.todos).not.toBe(before.metrics.todos);
    expect(after.metrics.anyTodos).toBe(before.metrics.anyTodos);
    expect(after.complete).not.toBe(before.complete);
  });

  test("changing todos from mean to median changes only todos", () => {
    const after = hashesOf({ ...original, metrics: { ...original.metrics, todos: { ...todos, stat: "median" } } });

    expect(after.measurement).toBe(before.measurement);
    expect(after.metrics.todos).not.toBe(before.metrics.todos);
    expect(after.metrics.anyTodos).toBe(before.metrics.anyTodos);
  });

  test("adding a third metric changes neither metric, but changes the complete hash", () => {
    const after = hashesOf({ ...original, metrics: { ...original.metrics, lines: { score: (v: { stdout: string }) => v.stdout.length, stat: "mean" } } });

    expect(after.measurement).toBe(before.measurement);
    expect(after.metrics.todos).toBe(before.metrics.todos);
    expect(after.metrics.anyTodos).toBe(before.metrics.anyTodos);
    expect(after.complete).not.toBe(before.complete);
  });

  test("counting FIXME as well, in the command, changes every hash", () => {
    const after = hashesOf({ ...original, command: "git grep -c -e TODO -e FIXME -- src" });

    expect(after.measurement).not.toBe(before.measurement);
    expect(after.metrics.todos).not.toBe(before.metrics.todos);
    expect(after.metrics.anyTodos).not.toBe(before.metrics.anyTodos);
  });

  test("a new version of the instrument changes every hash", () => {
    const after = hashesOf({ ...original, version: 2 });

    expect(after.measurement).not.toBe(before.measurement);
    expect(after.metrics.todos).not.toBe(before.metrics.todos);
    expect(after.metrics.anyTodos).not.toBe(before.metrics.anyTodos);
  });

  test("changing which way is better changes that metric", () => {
    const after = hashesOf({ ...original, metrics: { ...original.metrics, todos: { ...todos, better: "higher" } } });

    expect(after.metrics.todos).not.toBe(before.metrics.todos);
  });

  test("the same declaration, written again, has the same hashes", () => {
    expect(hashesOf(structuredClone({ ...original, metrics: {} }))).toEqual(hashesOf({ ...original, metrics: {} }));
    expect(hashesOf({ ...original })).toEqual(before);
  });
});

describe(metricHash, () => {
  test("is the hash of its measurement's hash, its name, its score's source, its stat and which way is better", () => {
    const hash = metricHash("m1", "total", { score: (v: number) => v + 1, stat: "sum" });

    expect(hash).toBe(metricHash("m1", "total", { score: (v: number) => v + 1, stat: "sum" }));
    expect(hash).not.toBe(metricHash("m1", "sum", { score: (v: number) => v + 1, stat: "sum" }));
    expect(hash).not.toBe(metricHash("m2", "total", { score: (v: number) => v + 1, stat: "sum" }));
  });

  test("a metric with no score hashes the same whatever the instrument's default is", () => {
    expect(scoreSource({ stat: "rate" })).toBe(scoreSource({ stat: "rate" }));
    expect(metricHash("m1", "passes", { stat: "rate" })).toBe(metricHash("m1", "passes", { stat: "rate" }));
  });

  test("a score's source is its text, so spacing and comments in the file don't count", () => {
    // prettier-ignore
    const spaced: Metric = { score: (v: number) =>   v   * 2, stat: "mean" };
    const plain: Metric = {
      // doubled
      score: (v: number) => v * 2,
      stat: "mean",
    };

    expect(scoreSource(spaced)).toBe(scoreSource(plain));
  });
});

describe(completeMetricsHash, () => {
  test("doesn't depend on the order of measurements or metrics", () => {
    const a = { measurement: "a", metrics: { x: "1", y: "2" } };
    const b = { measurement: "b", metrics: { z: "3" } };

    expect(completeMetricsHash([a, b])).toBe(completeMetricsHash([b, { measurement: "a", metrics: { y: "2", x: "1" } }]));
  });

  test("differs when the same metric hash is under another measurement's name", () => {
    expect(completeMetricsHash([{ measurement: "a", metrics: { x: "1" } }])).not.toBe(completeMetricsHash([{ measurement: "b", metrics: { x: "1" } }]));
  });
});
