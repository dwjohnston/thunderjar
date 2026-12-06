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
import type { Measurement } from "./config/measurements.ts";
import { richRuns } from "../services/RunDataStore/relational/samples.ts";
import type { ContainerRunRecord, RecordedMeasure } from "../services/RunDataStore/RunDataStore.ts";
import { containerRunId } from "./containerRunId.ts";
import { completeMetricsHash, metricHashes } from "./metricHash.ts";
import { instruments } from "../instruments/instruments.ts";
import { scoreRuns } from "./scoreRuns.ts";

const SCORED_AT = "2026-12-01T00:00:00.000Z";

const words: Measurement = {
  name: "words",
  declaration: {
    instrument: "shell",
    config: { command: "wc -w notes.txt" },
    metrics: {
      count: { score: (v: { stdout: string }) => Number(v.stdout), stat: "mean" },
      any: { score: (v: { stdout: string }) => Number(v.stdout) > 0, stat: "rate" },
      long: { score: (v: { stdout: string }) => (v.stdout === "" ? undefined : Number(v.stdout) > 100), stat: "rate" },
    },
  } as never,
  config: { command: "wc -w notes.txt" },
  contentHash: "w".repeat(64),
};

const measured = (stdout: string, contentHash = words.contentHash): RecordedMeasure => ({
  instrument: "shell",
  contentHash,
  measuredAt: "2026-11-30T00:00:00.000Z",
  outcome: { outcome: "measured", data: { stdout } },
});

const run = (result: Record<string, RecordedMeasure>, more: Partial<ContainerRunRecord> = {}): ContainerRunRecord => ({ ...richRuns.plain, result, ...more });

describe(scoreRuns, () => {
  test("scores each metric of a run's latest pass, booleans as 1 and 0", () => {
    const { scoring, unscored } = scoreRuns(instruments, { task: "notes", measurements: [words], runs: [run({ words: measured("7") })], scoredAt: SCORED_AT });

    expect(unscored).toEqual([]);
    const metrics = metricHashes(words.contentHash, words.declaration.metrics);
    expect(scoring.runs).toEqual([
      {
        containerRunId: containerRunId(richRuns.plain),
        pass: 1,
        metricsHash: completeMetricsHash([{ measurement: "words", metrics }]),
        scoredAt: SCORED_AT,
        values: [
          { measurement: "words", metric: "count", metricHash: metrics.count!, outcome: "scored", value: 7 },
          { measurement: "words", metric: "any", metricHash: metrics.any!, outcome: "scored", value: 1 },
          { measurement: "words", metric: "long", metricHash: metrics.long!, outcome: "scored", value: 0 },
        ],
      },
    ]);
  });

  test("records the definitions it scored by, and the task's description", () => {
    const { scoring } = scoreRuns(instruments, { task: "notes", description: "Write notes.", measurements: [words], runs: [], scoredAt: SCORED_AT });

    expect(scoring.task).toBe("notes");
    expect(scoring.description).toBe("Write notes.");
    expect(scoring.measurements).toEqual([{ task: "notes", measurement: "words", measurementHash: words.contentHash, instrument: "shell", config: { command: "wc -w notes.txt" } }]);
    expect(scoring.metrics.map((m) => [m.metric, m.stat, m.scoreSource.includes("Number(v.stdout)")])).toEqual([
      ["count", "mean", true],
      ["any", "rate", true],
      ["long", "rate", true],
    ]);
  });

  test("editing the task's description changes no hash", () => {
    const score = (description: string) => scoreRuns(instruments, { task: "notes", description, measurements: [words], runs: [run({ words: measured("7") })], scoredAt: SCORED_AT }).scoring;
    const [before, after] = [score("Write notes."), score("Write short notes.")];

    expect(after.runs[0]!.metricsHash).toBe(before.runs[0]!.metricsHash);
    expect(after.metrics.map((m) => m.metricHash)).toEqual(before.metrics.map((m) => m.metricHash));
    expect(after.measurements).toEqual(before.measurements);
  });

  test("a score that doesn't apply, or fails, is a value saying so", () => {
    const { scoring } = scoreRuns(instruments, { task: "notes", measurements: [words], runs: [run({ words: measured("") })], scoredAt: SCORED_AT });

    const byMetric = Object.fromEntries(scoring.runs[0]!.values.map((v) => [v.metric, v]));
    expect(byMetric.long).toMatchObject({ outcome: "notApplicable" });
    expect(byMetric.count).toMatchObject({ outcome: "scored", value: 0 });
  });

  test("a measure that was skipped or errored scores each metric as not applicable or errored, with why", () => {
    const skipped: RecordedMeasure = { ...measured(""), outcome: { outcome: "skipped", reason: "no tool calls" } };
    const errored: RecordedMeasure = { ...measured(""), outcome: { outcome: "erroredWhileMeasuring", error: { message: "boom" } } };
    const { scoring } = scoreRuns(instruments, { task: "notes", measurements: [words], runs: [run({ words: skipped }), run({ words: errored }, { iteration: 2 })], scoredAt: SCORED_AT });

    expect(scoring.runs[0]!.values.map((v) => [v.outcome, v.message])).toEqual(Array(3).fill(["notApplicable", "no tool calls"]));
    expect(scoring.runs[1]!.values.map((v) => [v.outcome, v.message])).toEqual(Array(3).fill(["errored", "boom"]));
  });

  test("scores the latest pass of a remeasured run", () => {
    const { scoring } = scoreRuns(instruments, { task: "notes", measurements: [words], runs: [run({ words: measured("3") }, { earlierResults: [{ words: measured("1") }] })], scoredAt: SCORED_AT });

    expect(scoring.runs[0]!.pass).toBe(2);
    expect(scoring.runs[0]!.values[0]!.value).toBe(3);
  });

  test("leaves out, with why, a run never measured, or whose measures aren't of the measurements as they are", () => {
    const { scoring, unscored } = scoreRuns(instruments, {
      task: "notes",
      measurements: [words],
      runs: [run({}), run({ words: measured("3", "old") }, { iteration: 2 }), run({ other: measured("3") }, { iteration: 3 })],
      scoredAt: SCORED_AT,
    });

    expect(scoring.runs).toEqual([]);
    expect(unscored.map(({ run, reason }) => [run.iteration, reason])).toEqual([
      [1, "never measured"],
      [2, "words has changed since it was measured"],
      [3, "words wasn't measured"],
    ]);
  });

  test("records a bare definition, hash and instrument only, of a measure taken by a measurement edited since", () => {
    const { scoring } = scoreRuns(instruments, {
      task: "notes",
      measurements: [words],
      runs: [run({ words: measured("3", "old") }), run({ words: measured("3", "old") }, { iteration: 2 }), run({ gone: measured("3", "g") }, { iteration: 3 })],
      scoredAt: SCORED_AT,
    });

    expect(scoring.measurements).toEqual([
      { task: "notes", measurement: "words", measurementHash: words.contentHash, instrument: "shell", config: { command: "wc -w notes.txt" } },
      { task: "notes", measurement: "words", measurementHash: "old", instrument: "shell" },
      { task: "notes", measurement: "gone", measurementHash: "g", instrument: "shell" },
    ]);
  });
});
