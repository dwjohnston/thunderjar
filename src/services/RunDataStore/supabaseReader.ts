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

// Reads a postgresStore's read-only viewer schema through the Supabase Data API, as the anon role:
// what the viewer's page reads when no `thunderjar view` server stands between it and the store.
// It runs in a browser, so nothing here, or in what it imports, may use Bun.
import type { Http } from "../Http/Http.ts";
import { shownGroup, sortedGroups, sortedMetrics } from "./comparison.ts";
import type { ExecutionRecord, MetricDefinition, MetricValue, RunDataStore, RunScores, RunTotals, TaskComparison } from "./RunDataStore.ts";
import {
  type ContainerRunRow,
  containerRunsFromTables,
  executionFromRow,
  type ExecutionRow,
  type MeasureRow,
  type ParameterRow,
  type PermutationRow,
  type TokenCostRow,
  type TurnRow,
} from "./relational/rows.ts";
import * as T from "./relational/tables.ts";

/** Where a Supabase project's Data API is, and the viewer schema to read. */
export type SupabaseConfig = { url: string; anonKey: string; schema: string };

/** The reads of the run data store the viewer makes, and each execution's task, which is all its list of tasks takes. */
export type SupabaseReader = Pick<RunDataStore, "executionsPage" | "getExecution" | "containerRunsOf" | "scoresOf" | "comparisonOf"> & {
  /** The task of every execution: only that, so it stays small. */
  executionTasks(): Promise<{ task: string }[]>;
};

/** How many rows the Data API gives at most per request, by default: longer lists are read in pages of this. */
export const SUPABASE_PAGE = 1000;

/** The `select` of a view over `table`, its JSON columns as text, so JSON's null and SQL's NULL differ, as the store reads them. */
const selectOf = (table: T.Table) =>
  Object.keys(table.columns)
    .map((c) => (T.typeOf(table, c) === "json" ? `${c}::text` : c))
    .join(",");

type MetricValueRow = { container_run_id: string; measurement: string; metric: string; metric_hash: string; scored_at: string; outcome: MetricValue["outcome"]; value: number | null; message: string | null; pass: number };

/** What of a container run's row says which of its metric values are current. */
type ScoredRunRow = Pick<ContainerRunRow, "container_run_id" | "metrics_hash" | "measured_pass">;

/**
 * Each run's current scores, from its row and the metric values of its current pass: those last
 * scored, as the store's scoresOf gives them. A run never scored is left out.
 */
export function scoresOfRows(runs: ScoredRunRow[], values: MetricValueRow[]): RunScores[] {
  return runs.flatMap((run) => {
    if (run.metrics_hash === null || run.measured_pass === null) return [];
    const ofRun = values.filter((v) => v.container_run_id === run.container_run_id && v.pass === run.measured_pass);
    const scoredAt = ofRun.map((v) => v.scored_at).reduce<string | undefined>((a, b) => (a === undefined || b > a ? b : a), undefined);
    if (scoredAt === undefined) return [];
    return [
      {
        containerRunId: run.container_run_id,
        pass: run.measured_pass,
        metricsHash: run.metrics_hash,
        scoredAt,
        values: ofRun
          .filter((v) => v.scored_at === scoredAt)
          .map((v) => ({
            measurement: v.measurement,
            metric: v.metric,
            metricHash: v.metric_hash,
            outcome: v.outcome,
            ...(v.value === null ? {} : { value: Number(v.value) }),
            ...(v.message === null ? {} : { message: v.message }),
          })),
      },
    ];
  });
}

/**
 * Reads the read-only views in `schema` through the Supabase Data API at `url`, as the anon role,
 * with `http`. The schema must be exposed, and granted to anon: see the tj-config skill. The views
 * are the relational tables' (migrations 4 and 5), and an execution's container runs are put
 * together from their rows as the store does.
 */
export function createSupabaseReader({ url, anonKey, schema }: SupabaseConfig, http: Http): SupabaseReader {
  /** The rows, and with `count`, how many match in all, from the Content-Range header, e.g. `0-24/310`. */
  const counted = async <R>(view: string, query: string, count = false): Promise<{ rows: R[]; total?: number }> => {
    const headers: Record<string, string> = { apikey: anonKey, Authorization: `Bearer ${anonKey}`, "Accept-Profile": schema };
    if (count) headers.Prefer = "count=exact";
    const res = await http.fetch(`${url.replace(/\/$/, "")}/rest/v1/${view}?${query}`, { headers });
    const body = await res.json();
    if (!res.ok) throw new Error(`Supabase: ${body.message ?? res.statusText}${body.hint ? ` (${body.hint})` : ""}`);
    const total = Number(res.headers.get("Content-Range")?.split("/")[1]);
    return { rows: body as R[], ...(Number.isFinite(total) && { total }) };
  };
  const rows = async <R>(view: string, query: string): Promise<R[]> => (await counted<R>(view, query)).rows;
  /** Every row of `view` of execution `id`, selecting `select`, read a page at a time. */
  const pagesOf = async <R>(view: string, select: string, id: string, order: string): Promise<R[]> => {
    const all: R[] = [];
    for (let offset = 0; ; offset += SUPABASE_PAGE) {
      const page = await rows<R>(view, `select=${select}&execution_id=eq.${encodeURIComponent(id)}&order=${order}&offset=${offset}&limit=${SUPABASE_PAGE}`);
      all.push(...page);
      if (page.length < SUPABASE_PAGE) return all;
    }
  };
  /** Every row of `table`'s view of execution `id`, decoded. */
  const rowsOf = async <R>(table: T.Table, view: string, id: string, order: string): Promise<R[]> =>
    (await pagesOf<T.Row>(view, selectOf(table), id, order)).map((row) => T.decode(table, row) as R);

  return {
    async executionsPage({ offset, limit, task }) {
      const filter = task === undefined ? "" : `&task=eq.${encodeURIComponent(task)}`;
      const { rows: executions, total } = await counted<T.Row & { totals: RunTotals | null }>(
        "executions",
        `select=${selectOf(T.executions)},totals${filter}&order=execution_id.desc&offset=${offset}&limit=${limit}`,
        true,
      );
      // Totals are saved with the summary, when the execution finishes.
      const none: RunTotals = { runs: 0, withTokens: 0, withCost: 0 };
      return {
        items: executions.map((row) => ({ ...executionFromRow(T.decode(T.executions, row) as ExecutionRow), totals: row.totals ?? none })),
        total: total ?? offset + executions.length,
      };
    },
    executionTasks: () => rows<{ task: string }>("executions", "select=task"),
    async getExecution(id): Promise<ExecutionRecord | undefined> {
      const [row] = await rows<T.Row>("executions", `select=${selectOf(T.executions)}&execution_id=eq.${encodeURIComponent(id)}`);
      return row === undefined ? undefined : executionFromRow(T.decode(T.executions, row) as ExecutionRow);
    },
    async containerRunsOf(id) {
      const [runs, permutations, parameters, turns, tokenCosts, measures] = await Promise.all([
        rowsOf<ContainerRunRow>(T.containerRuns, "container_runs", id, "permutation,iteration"),
        rowsOf<PermutationRow>(T.permutations, "permutations", id, "permutation"),
        rowsOf<ParameterRow>(T.permutationParameters, "permutation_parameters", id, "permutation,axis"),
        rowsOf<TurnRow>(T.turns, "turns", id, "container_run_id,turn"),
        rowsOf<TokenCostRow>(T.tokenCosts, "token_costs", id, "container_run_id,model"),
        rowsOf<MeasureRow>(T.measures, "measures", id, "container_run_id,pass,measurement"),
      ]);
      return containerRunsFromTables({ runs, permutations, parameters, turns, tokenCosts, measures });
    },
    async scoresOf(id) {
      const [runs, values] = await Promise.all([
        pagesOf<ScoredRunRow>("container_runs", "container_run_id,metrics_hash,measured_pass", id, "permutation,iteration"),
        rowsOf<MetricValueRow>(T.metricValues, "metric_values", id, "container_run_id,measurement,metric"),
      ]);
      return scoresOfRows(runs, values);
    },
    async comparisonOf(task, metricsHash): Promise<TaskComparison> {
      const of = `task=eq.${encodeURIComponent(task)}`;
      const [tasks, harnesses, groups] = await Promise.all([
        rows<{ description: string | null }>("tasks", `select=description&${of}`),
        rows<{ harness: string; collectors_version: number | null }>("harnesses", "select=harness,collectors_version"),
        rows<{ metrics_hash: string; latest_execution_id: string; runs: number }>("metric_groups", `select=metrics_hash,latest_execution_id,runs&${of}`),
      ]);
      const sorted = sortedGroups(groups.map((g) => ({ metricsHash: g.metrics_hash, latestExecutionId: g.latest_execution_id, runs: Number(g.runs) })));
      const shown = shownGroup(sorted, metricsHash);
      const metrics =
        shown === undefined
          ? []
          : (
              await rows<{ task: string; measurement: string; metric: string; metric_hash: string; measurement_hash: string; stat: string; better: string | null; score_source: string | null }>(
                "group_metrics",
                `select=task,measurement,metric,metric_hash,measurement_hash,stat,better,score_source&${of}&metrics_hash=eq.${encodeURIComponent(shown)}`,
              )
            ).map(
              (m): MetricDefinition => ({
                task: m.task,
                measurement: m.measurement,
                metric: m.metric,
                metricHash: m.metric_hash,
                measurementHash: m.measurement_hash,
                stat: m.stat,
                ...(m.better === null ? {} : { better: m.better as "higher" | "lower" }),
                scoreSource: m.score_source ?? "",
              }),
            );
      const description = tasks[0]?.description;
      return {
        task,
        ...(description === null || description === undefined ? {} : { description }),
        groups: sorted,
        ...(shown === undefined ? {} : { shown }),
        metrics: sortedMetrics(metrics),
        collectorsVersions: Object.fromEntries(harnesses.flatMap((h) => (h.collectors_version === null ? [] : [[h.harness, Number(h.collectors_version)]]))),
      };
    },
  };
}
