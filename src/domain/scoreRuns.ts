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

// Scores container runs' stored measures by the task's metrics as they are now, under their hashes
// (metricHash.ts), for the store to keep: `run` scores its own runs, `remeasure` the runs it
// measured again, and `rescore` every run of a task. Only a run's latest pass is scored, and only
// if it has a measure of every measurement, by the measurement as it is now: else its data needs a
// container, a remeasure, not a rescore.
import type { Measurement } from "./config/measurements.ts";
import type { ContainerRunRecord, MeasurementDefinition, MetricValue, RunScores, Scoring } from "../services/RunDataStore/RunDataStore.ts";
import { containerRunId } from "./containerRunId.ts";
import { completeMetricsHash, metricHashes, scoreSource } from "./metricHash.ts";
import { scoreOf, type ScoringInstruments } from "./scoreOf.ts";

export type ScoreRunsInput = {
  task: string;
  /** The task's description, recorded with its definitions. */
  description?: string;
  /** The task's measurements, as they are now. */
  measurements: Measurement[];
  runs: ContainerRunRecord[];
  /** ISO timestamp. */
  scoredAt: string;
};

/** A run that couldn't be scored, and why. */
export type Unscored = { run: ContainerRunRecord; reason: string };

/** The pass `run`'s `result` is: 1 more than its earlier results, or 0 if it was never measured. */
export const measuredPass = (run: Pick<ContainerRunRecord, "result" | "earlierResults">) =>
  Object.keys(run.result).length === 0 && run.earlierResults === undefined ? 0 : 1 + (run.earlierResults?.length ?? 0);

/** Why `run`'s latest pass can't be scored by `measurements`, or undefined if it can. */
function unscorable(run: ContainerRunRecord, measurements: Measurement[]): string | undefined {
  if (measuredPass(run) === 0) return "never measured";
  for (const { name, contentHash } of measurements) {
    const measure = run.result[name];
    if (measure === undefined) return `${name} wasn't measured`;
    if (measure.contentHash !== contentHash) return `${name} has changed since it was measured`;
  }
  return undefined;
}

/**
 * Bare definitions, hash and instrument only, of the measures of `unscored` runs taken by a
 * measurement edited since, or gone: the store keeps a row for every measurement hash it's seen.
 */
function bareDefinitions(task: string, measurements: Measurement[], unscored: Unscored[]): MeasurementDefinition[] {
  const current = new Set(measurements.map((m) => `${m.name}\0${m.contentHash}`));
  const bare = new Map<string, MeasurementDefinition>();
  for (const { run } of unscored) {
    for (const [measurement, { contentHash, instrument }] of Object.entries(run.result)) {
      const key = `${measurement}\0${contentHash}`;
      if (!current.has(key)) bare.set(key, { task, measurement, measurementHash: contentHash, instrument });
    }
  }
  return [...bare.values()];
}

export function scoreRuns(instruments: ScoringInstruments, { task, description, measurements, runs, scoredAt }: ScoreRunsInput): { scoring: Scoring; unscored: Unscored[]; metricsHash: string } {
  const hashes = measurements.map((m) => ({ measurement: m.name, metrics: metricHashes(m.contentHash, m.declaration.metrics) }));
  const metricsHash = completeMetricsHash(hashes);

  const scored: RunScores[] = [];
  const unscored: Unscored[] = [];
  for (const run of runs) {
    const reason = unscorable(run, measurements);
    if (reason !== undefined) {
      unscored.push({ run, reason });
      continue;
    }
    const values = measurements.flatMap(({ name, declaration }, index) => {
      const { outcome, instrument } = run.result[name]!;
      return Object.entries(declaration.metrics).map(([metric, declared]): MetricValue => {
        const at = { measurement: name, metric, metricHash: hashes[index]!.metrics[metric]! };
        if (outcome.outcome === "skipped") return { ...at, outcome: "notApplicable", ...(outcome.reason === undefined ? {} : { message: outcome.reason }) };
        if (outcome.outcome === "erroredWhileMeasuring") return { ...at, outcome: "errored", message: outcome.error.message };
        const result = scoreOf(instruments, instrument, declared, outcome.data);
        if ("failed" in result) return { ...at, outcome: "errored", message: result.failed };
        if ("notApplicable" in result) return { ...at, outcome: "notApplicable" };
        return { ...at, outcome: "scored", value: Number(result.score) };
      });
    });
    scored.push({ containerRunId: containerRunId(run), pass: measuredPass(run), metricsHash, scoredAt, values });
  }

  return {
    scoring: {
      task,
      ...(description === undefined ? {} : { description }),
      measurements: [
        ...measurements.map((m): MeasurementDefinition => ({ task, measurement: m.name, measurementHash: m.contentHash, instrument: m.declaration.instrument, config: m.declaration.config })),
        ...bareDefinitions(task, measurements, unscored),
      ],
      metrics: measurements.flatMap((m, index) =>
        Object.entries(m.declaration.metrics).map(([metric, declared]) => ({
          task,
          measurement: m.name,
          metric,
          metricHash: hashes[index]!.metrics[metric]!,
          measurementHash: m.contentHash,
          stat: declared.stat,
          ...(declared.better === undefined ? {} : { better: declared.better }),
          scoreSource: scoreSource(declared),
        })),
      ),
      runs: scored,
    },
    unscored,
    metricsHash,
  };
}
