// Where the viewer's app gets its data. The app asks a ViewDataSource, never a URL, so the same app
// can read from `thunderjar view`'s JSON API locally, or from elsewhere when it's deployed.
import { createContext, useContext } from "react";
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
} from "../../../../services/RunDataStore/relational/rows.ts";
import * as T from "../../../../services/RunDataStore/relational/tables.ts";
import { shownGroup, sortedGroups, sortedMetrics } from "../../../../services/RunDataStore/comparison.ts";
import type { Reply } from "../../../../api/declarations.ts";
import type { ContainerRunRecord, MetricDefinition, MetricValue, RunScores, TaskComparison } from "../../../../services/RunDataStore/RunDataStore.ts";
import { summariseExecution } from "../../../../execution/executionSummary.ts";
import { containerRunId } from "../../../../execution/containerRunId.ts";
import { endedCleanly } from "../../../../execution/runFacts.ts";
import type { RunTotals } from "../../../format.ts";
import { RESULT_LEFT_OUT } from "./resultLeftOut.ts";
import { countTasks } from "./tasks.ts";
import { type TaskRuns, taskMetrics, taskRunsOf } from "./taskRuns.ts";
import type { ExecutionPage, ExecutionsQuery, ExecutionSummary, Page, TaskCount, TaskInfo } from "../view.ts";

export interface ViewDataSource {
  /** Every project there is to pick from, by name. */
  listProjects(): Promise<string[]>;
  /** A page of executions, newest first, and how many match in all. */
  listExecutions(query: ExecutionsQuery): Promise<Page<ExecutionSummary>>;
  /** Each task and how many executions ran it, most first. */
  listTasks(): Promise<TaskCount[]>;
  /**
   * One execution and its container runs, its metrics of the group of the task's runs `metricsHash`
   * names, or else the newest. Rejects with a readable message if there's none.
   */
  getExecution(id: string, metricsHash?: string): Promise<ExecutionPage>;
  /** A task, and its description as the store has it. */
  getTask(task: string): Promise<TaskInfo>;
  /** Every container run of a task, whichever execution it came from, with its scored values, and the task's metrics. */
  getTaskRuns(task: string): Promise<TaskRuns>;
  /** A container run's final reply, read only when its details are opened. Absent if the run predates final replies. */
  getReply(executionId: string, containerRunId: string): Promise<{ reply?: Reply }>;
}

/** The JSON at `url`, or an Error with the API's `error` message. */
async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  const body = await res.json();
  if (!res.ok) throw new Error(body.error ?? res.statusText);
  return body as T;
}

/**
 * Reads `thunderjar view`'s JSON API, served at `base`, by default the page's own server: of
 * `project`, if given, else of the server's own project.
 */
export function apiDataSource(base = "", project?: string): ViewDataSource {
  /** `path` with `params`, and the project. */
  const at = (path: string, params: Record<string, string> = {}) => {
    const query = new URLSearchParams({ ...params, ...(project !== undefined && { project }) }).toString();
    return `${base}${path}${query === "" ? "" : `?${query}`}`;
  };
  return {
    listProjects: () => getJson(`${base}/api/projects`),
    listExecutions: ({ offset, limit, task }) => getJson(at("/api/executions", { offset: String(offset), limit: String(limit), ...(task !== undefined && { task }) })),
    listTasks: () => getJson(at("/api/tasks")),
    getExecution: (id, metricsHash) => getJson(at(`/api/executions/${encodeURIComponent(id)}`, metricsHash === undefined ? {} : { metricsHash })),
    getTask: (task) => getJson(at(`/api/tasks/${encodeURIComponent(task)}`)),
    getTaskRuns: (task) => getJson(at(`/api/tasks/${encodeURIComponent(task)}/runs`)),
    getReply: (executionId, id) => getJson(at(`/api/executions/${encodeURIComponent(executionId)}/runs/${encodeURIComponent(id)}/reply`)),
  };
}

/**
 * Where a Supabase project's Data API is, the viewer schema to read, and the Thunderjar project
 * whose runs to show, as `view-config.json` gives it. With `allProjects`, the page may show any
 * project's instead, picked by a selector.
 */
export type SupabaseConfig = { url: string; anonKey: string; schema: string; project: string; allProjects?: boolean };

/** How many rows the Data API gives at most per request, by default: longer lists are read in pages of this. */
export const SUPABASE_PAGE = 1000;

/**
 * The `select` of a view over `table`, its JSON columns as text, so JSON's null and SQL's NULL
 * differ, as the store reads them; without the columns `leftOut`.
 */
const selectOf = (table: T.Table, leftOut: readonly string[] = []) =>
  Object.keys(table.columns)
    .filter((c) => !leftOut.includes(c))
    .map((c) => (T.typeOf(table, c) === "json" ? `${c}::text` : c))
    .join(",");

/**
 * Reads the read-only views in `schema` through the Supabase Data API at `url`, as the anon role.
 * The schema must be exposed, and granted to anon: see the tj-config skill. The views are the
 * relational tables' (migrations 4 and 5), and an execution's container runs are put together from
 * their rows as the store does. Its summary is worked out here, from the store's metric values and
 * definitions, as `thunderjar view` does: no project code.
 */
export function supabaseDataSource({ url, anonKey, schema, project }: SupabaseConfig): ViewDataSource {
  // Only this project's rows of the views that have a project: the rest are reached through them.
  const mine = `project=eq.${encodeURIComponent(project)}`;
  /** The rows, and with `count`, how many match in all, from the Content-Range header, e.g. `0-24/310`. */
  const counted = async <R>(view: string, query: string, count = false): Promise<{ rows: R[]; total?: number }> => {
    const headers: Record<string, string> = { apikey: anonKey, Authorization: `Bearer ${anonKey}`, "Accept-Profile": schema };
    if (count) headers.Prefer = "count=exact";
    const res = await fetch(`${url.replace(/\/$/, "")}/rest/v1/${view}?${query}`, { headers });
    const body = await res.json();
    if (!res.ok) throw new Error(`Supabase: ${body.message ?? res.statusText}${body.hint ? ` (${body.hint})` : ""}`);
    const total = Number(res.headers.get("Content-Range")?.split("/")[1]);
    return { rows: body as R[], ...(Number.isFinite(total) && { total }) };
  };
  const rows = async <R>(view: string, query: string): Promise<R[]> => (await counted<R>(view, query)).rows;
  /** How `task`'s runs compare, as the store's comparisonOf gives it, from the views. */
  const comparisonOf = async (task: string, metricsHash?: string): Promise<TaskComparison> => {
    const of = `task=eq.${encodeURIComponent(task)}&${mine}`;
    const [tasks, harnesses, groups] = await Promise.all([
      rows<{ description: string | null }>("tasks", `select=description&${of}`),
      rows<{ harness: string; collectors_version: number | null }>("harnesses", `select=harness,collectors_version&${mine}`),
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
  };
  /** Every row of `view` that `filter` picks, read a page at a time. */
  const paged = async <R>(view: string, select: string, filter: string, order: string): Promise<R[]> => {
    const all: R[] = [];
    for (let offset = 0; ; offset += SUPABASE_PAGE) {
      const page = await rows<R>(view, `select=${select}&${filter}&order=${order}&offset=${offset}&limit=${SUPABASE_PAGE}`);
      all.push(...page);
      if (page.length < SUPABASE_PAGE) return all;
    }
  };
  const ofExecution = (id: string) => `execution_id=eq.${encodeURIComponent(id)}`;
  /** Every row of `table`'s view of execution `id`, decoded. */
  const rowsOf = async <R>(table: T.Table, view: string, id: string, order: string): Promise<R[]> =>
    (await paged<T.Row>(view, selectOf(table), ofExecution(id), order)).map((row) => T.decode(table, row) as R);
  /**
   * Execution `id`'s turns, each result file as RESULT_LEFT_OUT, or null if there's none. Their
   * replies and stderr are left out: a reply is read when its run's details are opened, and stderr
   * only for a run that didn't end cleanly.
   */
  const turnsOf = async (id: string): Promise<TurnRow[]> => {
    const order = "container_run_id,turn";
    const [turns, withResult] = await Promise.all([
      paged<T.Row>("turns", selectOf(T.turns, ["harness_result", "harness_stderr", "reply"]), ofExecution(id), order),
      paged<{ container_run_id: string; turn: number }>("turns", "container_run_id,turn", `${ofExecution(id)}&harness_result=not.is.null`, order),
    ]);
    const present = new Set(withResult.map((t) => `${t.container_run_id}/${t.turn}`));
    return turns.map((row) => ({
      ...(T.decode(T.turns, row) as TurnRow),
      harness_result: present.has(`${row.container_run_id}/${row.turn}`) ? RESULT_LEFT_OUT : null,
      harness_stderr: null,
    }));
  };
  /** `runs` with their last turn's result file and stderr, for those that didn't end cleanly: their failure hints need them. */
  const withUncleanResults = async (runs: ContainerRunRecord[]): Promise<ContainerRunRecord[]> => {
    const unclean = runs.filter((run) => !endedCleanly(run.execution, run.harnessResult)).map(containerRunId);
    if (unclean.length === 0) return runs;
    const found = await paged<{ container_run_id: string; turn: number; harness_result: string | null; harness_stderr: string | null }>(
      "turns",
      "container_run_id,turn,harness_result,harness_stderr",
      `container_run_id=in.(${unclean.map((id) => encodeURIComponent(`"${id}"`)).join(",")})`,
      "container_run_id,turn",
    );
    // In turn order, so each run's last turn is the one kept.
    const last = new Map(found.map((t) => [t.container_run_id, t]));
    return runs.map((run) => {
      const turn = last.get(containerRunId(run));
      return turn === undefined ? run : { ...run, harnessResult: turn.harness_result, harnessStderr: turn.harness_stderr };
    });
  };
  /** Execution `id`'s container runs, put together from their rows as the store does, and their current scores. */
  const runsAndScoresOf = async (id: string): Promise<{ containerRuns: ContainerRunRecord[]; scores: RunScores[] }> => {
    const [runs, permutations, parameters, turns, tokenCosts, measures, values] = await Promise.all([
      rowsOf<ContainerRunRow>(T.containerRuns, "container_runs", id, "permutation,iteration"),
      rowsOf<PermutationRow>(T.permutations, "permutations", id, "permutation"),
      rowsOf<ParameterRow>(T.permutationParameters, "permutation_parameters", id, "permutation,axis"),
      turnsOf(id),
      rowsOf<TokenCostRow>(T.tokenCosts, "token_costs", id, "container_run_id,model"),
      rowsOf<MeasureRow>(T.measures, "measures", id, "container_run_id,pass,measurement"),
      rowsOf<MetricValueRow>(T.metricValues, "metric_values", id, "container_run_id,measurement,metric"),
    ]);
    return { containerRuns: containerRunsFromTables({ runs, permutations, parameters, turns, tokenCosts, measures }), scores: scoresOf(runs, values) };
  };
  return {
    async listProjects() {
      // The Data API has no DISTINCT: each execution's project, a page at a time.
      const found = new Set([project]);
      for (let offset = 0; ; offset += SUPABASE_PAGE) {
        const page = await rows<{ project: string }>("executions", `select=project&order=project&offset=${offset}&limit=${SUPABASE_PAGE}`);
        for (const row of page) found.add(row.project);
        if (page.length < SUPABASE_PAGE) return [...found].sort();
      }
    },
    async listExecutions({ offset, limit, task }) {
      const filter = task === undefined ? "" : `&task=eq.${encodeURIComponent(task)}`;
      const { rows: executions, total } = await counted<T.Row & { totals: RunTotals | null }>(
        "executions",
        `select=${selectOf(T.executions)},totals&${mine}${filter}&order=execution_id.desc&offset=${offset}&limit=${limit}`,
        true,
      );
      // Totals are saved with the summary, when the execution finishes.
      const none: RunTotals = { runs: 0, withTokens: 0, withCost: 0 };
      return {
        items: executions.map((row) => ({ ...executionFromRow(T.decode(T.executions, row) as ExecutionRow), totals: row.totals ?? none })),
        total: total ?? offset + executions.length,
      };
    },
    async listTasks() {
      // Only each execution's task, so this stays small.
      return countTasks(await rows<{ task: string }>("executions", `select=task&${mine}`));
    },
    async getExecution(id, metricsHash) {
      const [executions, { containerRuns, scores }] = await Promise.all([rows<T.Row>("executions", `select=${selectOf(T.executions)}&execution_id=eq.${encodeURIComponent(id)}&${mine}`), runsAndScoresOf(id)]);
      const [row] = executions;
      if (row === undefined) throw new Error(`No execution ${id} recorded.`);
      const execution = executionFromRow(T.decode(T.executions, row) as ExecutionRow);
      const [comparison, withHints] = await Promise.all([comparisonOf(execution.task, metricsHash), withUncleanResults(containerRuns)]);
      return { summary: summariseExecution(execution, withHints, { comparison, scores }), containerRuns };
    },
    async getTaskRuns(task) {
      const [executions, comparison] = await Promise.all([
        rows<{ execution_id: string }>("executions", `select=execution_id&task=eq.${encodeURIComponent(task)}&${mine}&order=execution_id.desc`),
        comparisonOf(task),
      ]);
      const [each, groups] = await Promise.all([
        Promise.all(executions.map((e) => runsAndScoresOf(e.execution_id))),
        Promise.all(comparison.groups.map((g) => comparisonOf(task, g.metricsHash))),
      ]);
      return taskRunsOf(
        task,
        comparison.description,
        each.flatMap((e) => e.containerRuns),
        each.flatMap((e) => e.scores),
        taskMetrics(groups.flatMap((g) => g.metrics)),
      );
    },
    async getReply(executionId, id) {
      const [last] = await rows<T.Row>(
        "turns",
        `select=reply::text&execution_id=eq.${encodeURIComponent(executionId)}&container_run_id=eq.${encodeURIComponent(id)}&order=turn.desc&limit=1`,
      );
      const reply = last === undefined ? undefined : (T.decode(T.turns, last).reply as Reply | undefined);
      return reply === undefined ? {} : { reply };
    },
    async getTask(task) {
      const [found] = await rows<{ description: string | null }>("tasks", `select=description&task=eq.${encodeURIComponent(task)}&${mine}`);
      const description = found?.description ?? undefined;
      return { task, ...(description === undefined ? {} : { description }) };
    },
  };
}

type MetricValueRow = { container_run_id: string; measurement: string; metric: string; metric_hash: string; scored_at: string; outcome: MetricValue["outcome"]; value: number | null; message: string | null; pass: number };

/**
 * Each run's current scores, from its row and the metric values of its current pass: those last
 * scored, as the store's scoresOf gives them. A run never scored is left out.
 */
export function scoresOf(runs: ContainerRunRow[], values: MetricValueRow[]): RunScores[] {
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
 * How the page should read its data, as its server's `view-config.json` says. With `allProjects`,
 * it shows the project its URL's `?project=` names, or else `project`, and a selector of them.
 */
export type ViewConfig = { source: "api"; allProjects?: boolean; project?: string } | ({ source: "supabase" } & SupabaseConfig);

/** A data source that also loads ahead, e.g. when a link is hovered, so the click finds it loaded. */
export type CachedDataSource = ViewDataSource & { prefetch(load: (source: ViewDataSource) => Promise<unknown>): void };

/**
 * `source`, each answer kept for `ttlMs` and shared by whoever asks for it meanwhile, so a hover's
 * prefetch and the click after it make one request. A failed answer isn't kept.
 */
export function cachedDataSource(source: ViewDataSource, ttlMs = 30_000, now = () => Date.now()): CachedDataSource {
  const cache = new Map<string, { at: number; answer: Promise<unknown> }>();
  const cached = <T>(key: string, ask: () => Promise<T>): Promise<T> => {
    const hit = cache.get(key);
    if (hit && now() - hit.at < ttlMs) return hit.answer as Promise<T>;
    const answer = ask();
    cache.set(key, { at: now(), answer });
    answer.catch(() => cache.get(key)?.answer === answer && cache.delete(key));
    return answer;
  };
  const self: CachedDataSource = {
    listProjects: () => cached("projects", () => source.listProjects()),
    listExecutions: (query) => cached(`executions:${JSON.stringify([query.offset, query.limit, query.task])}`, () => source.listExecutions(query)),
    listTasks: () => cached("tasks", () => source.listTasks()),
    getExecution: (id, metricsHash) => cached(`execution:${id}:${metricsHash ?? ""}`, () => source.getExecution(id, metricsHash)),
    getTask: (task) => cached(`task:${task}`, () => source.getTask(task)),
    getTaskRuns: (task) => cached(`taskRuns:${task}`, () => source.getTaskRuns(task)),
    getReply: (executionId, id) => cached(`reply:${id}`, () => source.getReply(executionId, id)),
    prefetch: (load) => void load(self).catch(() => {}),
  };
  return self;
}

/**
 * The project the page shows: with `allProjects`, the one `search`, the URL's query, names, or
 * else the config's; undefined if neither names one, for the server's own. Without, the config's.
 */
export function shownProject(config: ViewConfig, search: string): string | undefined {
  const asked = config.allProjects ? new URLSearchParams(search).get("project") || undefined : undefined;
  return asked ?? config.project;
}

/** The data source `config` names, of `project`, cached. */
export const dataSourceFor = (config: ViewConfig, project = config.project): CachedDataSource =>
  cachedDataSource(config.source === "supabase" ? supabaseDataSource({ ...config, project: project ?? config.project }) : apiDataSource("", project));

export const DataSourceContext = createContext<ViewDataSource>(apiDataSource());

/** Loads ahead what `load` asks for, if the data source caches; otherwise does nothing. */
export function usePrefetch(): (load: (source: ViewDataSource) => Promise<unknown>) => void {
  const source = useContext(DataSourceContext);
  return (load) => {
    if ("prefetch" in source) (source as CachedDataSource).prefetch(load);
  };
}

export const useDataSource = () => useContext(DataSourceContext);
