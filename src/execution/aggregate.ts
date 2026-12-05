// Combining a permutation's iterations into its aggregation result (PRD 085). Each iteration's
// metric values, as the store keeps them under its metrics hash, are combined by the metric's one
// statistic. Nothing is zero-filled: an iteration whose measure has no value (skipped, or errored
// while measuring) is left out of every metric of it, and one whose value doesn't apply, failed, or
// is missing is left out of that metric. Each is counted, with why.
import type { Better, Stat } from "../api/declarations.ts";
import { type ScoreKind, STATS } from "../instruments/instruments.ts";
import { type Scored, scoreOf } from "./scoreOf.ts";
import type { ContainerRunRecord, MetricValue } from "../store/runDataStore.ts";

/** One metric's scores across a permutation's iterations. */
export type AggregatedMetric = {
  kind: ScoreKind;
  stat: Stat;
  better?: Better;
  /** Its statistic over the applicable scores, booleans counting as 1 and 0; undefined if there are none. */
  value: number | undefined;
  /** The measured iterations whose score is a number or a boolean. */
  applicable: number;
  /** The measured iterations whose score is undefined: the metric doesn't apply to them. */
  notApplicable: number;
  /** The measured iterations whose score threw, or wasn't a score of the kind its statistic combines, and why. */
  failed: { iteration: number; reason: string }[];
};

/** One measurement's measures across a permutation's iterations, and its metrics. */
export type AggregatedMeasurement = {
  /** The iterations with a measure to read: measured, not skipped or errored. */
  measured: number;
  metrics: Record<string, AggregatedMetric>;
};

/** Why an iteration is left out of a measurement's metrics, or of one of them. */
export type LeftOut = {
  iteration: number;
  measurement: string;
  /** The metric it's left out of, or undefined if it's left out of every metric of the measurement. */
  metric?: string;
  /** For a whole measurement, its outcome; for a metric, `notApplicable`, `scoreFailed`, or `notMeasured` if it has no value. */
  why: "skipped" | "erroredWhileMeasuring" | "notMeasured" | "notApplicable" | "scoreFailed";
  reason?: string;
};

/** A permutation's aggregation result: each measurement's, keyed by name, and what each leaves out. */
export type AggregatedPermutation = { measures: Record<string, AggregatedMeasurement>; leftOut: LeftOut[] };

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const mean = (xs: number[]) => sum(xs) / xs.length;

/** The middle value, or with an even count, the mean of the two middle values. */
const median = (xs: number[]) => {
  const sorted = xs.toSorted((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

/** Each statistic, over scores as numbers: booleans as 1 and 0, so a rate is a mean, and a count a sum. */
const STATISTICS: Record<Stat, (xs: number[]) => number> = {
  rate: mean,
  count: sum,
  mean,
  median,
  min: (xs) => Math.min(...xs),
  max: (xs) => Math.max(...xs),
  sum,
};

/** `stat` over `scores`, or undefined if there are none. */
export const combine = (stat: Stat, scores: number[]): number | undefined => (scores.length === 0 ? undefined : STATISTICS[stat](scores));

export { type Scored, scoreOf };

/** A measurement's metrics, as aggregateScored combines them. */
export type ScoredMeasurement = { name: string; metrics: { name: string; stat: Stat; kind: ScoreKind; better?: Better }[] };

/**
 * One permutation's aggregation result, from its container runs that compare, and `valuesOf` each,
 * its stored metric values, by each of `measurements`, keyed by name in their order.
 */
export function aggregateScored(
  runs: readonly ContainerRunRecord[],
  valuesOf: (run: ContainerRunRecord) => readonly MetricValue[],
  measurements: readonly ScoredMeasurement[],
): AggregatedPermutation {
  const leftOut: LeftOut[] = [];
  const measures = Object.fromEntries(
    measurements.map(({ name, metrics }) => {
      const counted: ContainerRunRecord[] = [];
      for (const run of runs) {
        const outcome = run.result[name]?.outcome;
        if (outcome?.outcome === "skipped") leftOut.push({ iteration: run.iteration, measurement: name, why: "skipped", reason: outcome.reason });
        else if (outcome?.outcome === "erroredWhileMeasuring") leftOut.push({ iteration: run.iteration, measurement: name, why: "erroredWhileMeasuring", reason: outcome.error.message });
        else counted.push(run);
      }
      const aggregated = Object.fromEntries(
        metrics.map(({ name: metricName, stat, kind, better }): [string, AggregatedMetric] => {
          const scores: number[] = [];
          const failed: AggregatedMetric["failed"] = [];
          let notApplicable = 0;
          for (const run of counted) {
            const { iteration } = run;
            const stored = valuesOf(run).find((v) => v.measurement === name && v.metric === metricName);
            if (stored?.outcome === "scored" && stored.value !== undefined) scores.push(stored.value);
            else if (stored?.outcome === "notApplicable") {
              notApplicable++;
              leftOut.push({ iteration, measurement: name, metric: metricName, why: "notApplicable" });
            } else if (stored?.outcome === "errored") {
              failed.push({ iteration, reason: stored.message ?? "" });
              leftOut.push({ iteration, measurement: name, metric: metricName, why: "scoreFailed", ...(stored.message === undefined ? {} : { reason: stored.message }) });
            } else leftOut.push({ iteration, measurement: name, metric: metricName, why: "notMeasured" });
          }
          return [metricName, { kind, stat, ...(better === undefined ? {} : { better }), value: combine(stat, scores), applicable: scores.length, notApplicable, failed }];
        }),
      );
      return [name, { measured: counted.length, metrics: aggregated }];
    }),
  );
  return { measures, leftOut };
}
