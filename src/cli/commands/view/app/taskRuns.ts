/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

// Every container run of a task, whichever execution it came from, as the task page reads it: its
// five parameters by name and hash, its time, tokens and cost, its final reply, and its scored
// metric values. Plain data, so the server can send it as JSON, and the app can import it.
import type { Reply } from "../../../../api/declarations.ts";
import { AXES, type Axis } from "../../../../config/permutations.ts";
import { containerRunId } from "../../../../execution/containerRunId.ts";
import { agentEnd, endedCleanly, knownCost, totalTokens } from "../../../../execution/runFacts.ts";
import type { ContainerRunRecord, MetricDefinition, RunScores } from "../../../../services/RunDataStore/RunDataStore.ts";

/** A metric of the task, as the task page compares it: keyed `<measurement>.<metric>`. */
export type TaskMetric = { key: string; measurement: string; metric: string; metricHash: string; stat: string; better?: "higher" | "lower" };

/** One container run of a task. */
export type TaskRun = {
  containerRunId: string;
  executionId: string;
  /** `<permutation>-<iteration>`, its name within its execution. */
  name: string;
  /** Each parameter's name and full parameter hash. */
  parameters: Record<Axis, { name: string; hash: string }>;
  /** The model ID its harness was given: the harness's hash doesn't cover it. */
  modelId: string;
  ranAt: string;
  durationMs: number;
  /** Absent if the run reported none. */
  tokens?: number;
  /** Absent if the run reported none that can be trusted. */
  costUsd?: number;
  /** How its agent ended, e.g. `done` or `exited 1`. */
  end: string;
  clean: boolean;
  reply?: Reply;
  /** Its scored values, by metric key. A metric it has no value for, or one scored under another metric hash, is absent. */
  values: Record<string, number>;
};

export type TaskRuns = { task: string; description?: string; metrics: TaskMetric[]; runs: TaskRun[] };

export const metricKey = ({ measurement, metric }: { measurement: string; metric: string }) => `${measurement}.${metric}`;

/**
 * The task's metrics, one per key, from `definitions` of its groups of runs, newest group first:
 * a metric defined in several keeps the newest group's definition.
 */
export function taskMetrics(definitions: readonly MetricDefinition[]): TaskMetric[] {
  const byKey = new Map<string, TaskMetric>();
  for (const d of definitions) {
    const key = metricKey(d);
    if (byKey.has(key)) continue;
    byKey.set(key, { key, measurement: d.measurement, metric: d.metric, metricHash: d.metricHash, stat: d.stat, ...(d.better === undefined ? {} : { better: d.better }) });
  }
  return [...byKey.values()].sort((a, b) => a.key.localeCompare(b.key));
}

/**
 * `runs` as the task page reads them, each with its values from `scores` that are scored, and
 * under the metric hash of `metrics`' definition: a value scored by another definition is left out.
 */
export function taskRunsOf(task: string, description: string | undefined, runs: readonly ContainerRunRecord[], scores: readonly RunScores[], metrics: readonly TaskMetric[]): TaskRuns {
  const hashOf = new Map(metrics.map((m) => [m.key, m.metricHash]));
  const scoresById = new Map(scores.map((s) => [s.containerRunId, s]));
  return {
    task,
    ...(description === undefined ? {} : { description }),
    metrics: [...metrics],
    runs: runs.map((run): TaskRun => {
      const id = containerRunId(run);
      const values: Record<string, number> = {};
      for (const v of scoresById.get(id)?.values ?? []) {
        const key = metricKey(v);
        if (v.outcome === "scored" && v.value !== undefined && hashOf.get(key) === v.metricHash) values[key] = v.value;
      }
      const tokens = totalTokens(run.tokenCosts);
      const costUsd = knownCost(run.tokenCosts);
      return {
        containerRunId: id,
        executionId: run.executionId,
        name: `${run.permutation}-${run.iteration}`,
        parameters: Object.fromEntries(AXES.map((axis) => [axis, { name: run.parameters[axis].name, hash: run.parameters[axis].parameterHash }])) as TaskRun["parameters"],
        modelId: run.harnessModel.modelId,
        ranAt: run.ranAt,
        durationMs: run.execution.finishedAt - run.execution.startedAt,
        ...(tokens === undefined ? {} : { tokens }),
        ...(costUsd === undefined ? {} : { costUsd }),
        end: agentEnd(run.execution, run.harnessResult),
        clean: endedCleanly(run.execution, run.harnessResult),
        ...(run.reply === undefined ? {} : { reply: run.reply }),
        values,
      };
    }),
  };
}
