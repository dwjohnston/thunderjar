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

// The hashes that decide a container run's numbers, beside the measurement hash (measurements.ts),
// which decides its data:
//
//   metric hash            of its measurement's hash, its name, its score function's source, its stat and `better`
//   complete metrics hash  of every metric hash of the task's measurements, by measurement and metric name
//
// Runs compare when their complete metrics hashes are equal. Descriptions and collectors versions
// are in none of them.
//
// A score function is hashed by its source, `toString()`, which under Bun is Bun's reprint of the
// code: types, comments and spacing don't count. What it calls, e.g. a helper or a list in the same
// file, isn't followed.
import { CryptoHasher } from "bun";
import type { Metric } from "../export/declarations.ts";

const sha256 = (data: string) => new CryptoHasher("sha256").update(data).digest("hex");

/** What a metric with no score hashes: the instrument's default score is covered by the instrument's version. */
export const DEFAULT_SCORE = "<default score>";

/** The source of `metric`'s score function, or DEFAULT_SCORE if it has none. */
export const scoreSource = (metric: Metric): string => metric.score?.toString() ?? DEFAULT_SCORE;

/** The hash of metric `name` of the measurement whose hash is `measurementHash`. */
export const metricHash = (measurementHash: string, name: string, metric: Metric): string =>
  sha256(JSON.stringify({ measurementHash, name, score: scoreSource(metric), stat: metric.stat, better: metric.better ?? null }));

/** The hash of each of `metrics`, by name. */
export const metricHashes = (measurementHash: string, metrics: Record<string, Metric>): Record<string, string> =>
  Object.fromEntries(Object.entries(metrics).map(([name, metric]) => [name, metricHash(measurementHash, name, metric)]));

/** The complete metrics hash of a task whose measurements have `measurements`' metric hashes. */
export function completeMetricsHash(measurements: { measurement: string; metrics: Record<string, string> }[]): string {
  const entries = measurements.flatMap(({ measurement, metrics }) => Object.entries(metrics).map(([metric, hash]) => [measurement, metric, hash]));
  entries.sort((a, b) => (a.join("\0") < b.join("\0") ? -1 : 1));
  return sha256(JSON.stringify(entries));
}
