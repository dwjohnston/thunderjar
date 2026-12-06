// Comparing a task's runs: grouping them by complete metrics hash, choosing the group shown, and
// ordering its metrics. Apart from RunDataStore.ts so the viewer's app can import it: it has no Bun.
import type { MetricDefinition, MetricsGroup } from "./RunDataStore.ts";

/** `groups`, newest first: by latest execution, then by most runs. */
export const sortedGroups = (groups: MetricsGroup[]) =>
  groups.toSorted((a, b) =>
    a.latestExecutionId !== b.latestExecutionId ? (a.latestExecutionId < b.latestExecutionId ? 1 : -1) : b.runs - a.runs || (a.metricsHash < b.metricsHash ? -1 : 1),
  );

/** `runs`' groups, newest first, as TaskComparison has them. */
export function metricsGroups(runs: { executionId: string; metricsHash: string }[]): MetricsGroup[] {
  const groups = new Map<string, MetricsGroup>();
  for (const { executionId, metricsHash } of runs) {
    const group = groups.get(metricsHash) ?? groups.set(metricsHash, { metricsHash, latestExecutionId: executionId, runs: 0 }).get(metricsHash)!;
    group.runs++;
    if (executionId > group.latestExecutionId) group.latestExecutionId = executionId;
  }
  return sortedGroups([...groups.values()]);
}

/** The group to show of `groups`: `wanted`, if it's one of them, or else the newest. */
export const shownGroup = (groups: MetricsGroup[], wanted?: string): string | undefined =>
  (groups.find((g) => g.metricsHash === wanted) ?? groups[0])?.metricsHash;

/** `metrics` by measurement, then metric name. */
export const sortedMetrics = (metrics: MetricDefinition[]) =>
  metrics.toSorted((a, b) => (a.measurement !== b.measurement ? (a.measurement < b.measurement ? -1 : 1) : a.metric < b.metric ? -1 : a.metric > b.metric ? 1 : 0));

