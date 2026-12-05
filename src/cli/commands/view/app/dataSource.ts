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
import type { RunTotals } from "../../../format.ts";
import { countTasks } from "./tasks.ts";
import type { ExecutionPage, ExecutionsQuery, ExecutionSummary, Page, TaskCount, TaskInfo } from "../view.ts";

export interface ViewDataSource {
  /** A page of executions, newest first, and how many match in all. */
  listExecutions(query: ExecutionsQuery): Promise<Page<ExecutionSummary>>;
  /** Each task and how many executions ran it, most first. */
  listTasks(): Promise<TaskCount[]>;
  /** One execution and its container runs. Rejects with a readable message if there's none. */
  getExecution(id: string): Promise<ExecutionPage>;
  /** A task, from the project's config. Without the config, e.g. from Supabase, it has no description. */
  getTask(task: string): Promise<TaskInfo>;
}

/** The JSON at `url`, or an Error with the API's `error` message. */
async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  const body = await res.json();
  if (!res.ok) throw new Error(body.error ?? res.statusText);
  return body as T;
}

/** Reads `thunderjar view`'s JSON API, served at `base`, by default the page's own server. */
export function apiDataSource(base = ""): ViewDataSource {
  return {
    listExecutions: ({ offset, limit, task }) => {
      const params = new URLSearchParams({ offset: String(offset), limit: String(limit), ...(task !== undefined && { task }) });
      return getJson(`${base}/api/executions?${params}`);
    },
    listTasks: () => getJson(`${base}/api/tasks`),
    getExecution: (id) => getJson(`${base}/api/executions/${encodeURIComponent(id)}`),
    getTask: (task) => getJson(`${base}/api/tasks/${encodeURIComponent(task)}`),
  };
}

/** Where a Supabase project's Data API is, and the viewer schema to read, as `view-config.json` gives it. */
export type SupabaseConfig = { url: string; anonKey: string; schema: string };

/** How many rows the Data API gives at most per request, by default: longer lists are read in pages of this. */
export const SUPABASE_PAGE = 1000;

/** The `select` of a view over `table`, its JSON columns as text, so JSON's null and SQL's NULL differ, as the store reads them. */
const selectOf = (table: T.Table) =>
  Object.keys(table.columns)
    .map((c) => (T.typeOf(table, c) === "json" ? `${c}::text` : c))
    .join(",");

/**
 * Reads the read-only views in `schema` through the Supabase Data API at `url`, as the anon role.
 * The schema must be exposed, and granted to anon: see the tj-config skill. The views are the
 * relational tables' (migration 4), and an execution's container runs are put together from their
 * rows as the store does.
 */
export function supabaseDataSource({ url, anonKey, schema }: SupabaseConfig): ViewDataSource {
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
  /** Every row of `table`'s view of execution `id`, decoded, read a page at a time. */
  const rowsOf = async <R>(table: T.Table, view: string, id: string, order: string): Promise<R[]> => {
    const all: T.Row[] = [];
    for (let offset = 0; ; offset += SUPABASE_PAGE) {
      const page = await rows<T.Row>(view, `select=${selectOf(table)}&execution_id=eq.${encodeURIComponent(id)}&order=${order}&offset=${offset}&limit=${SUPABASE_PAGE}`);
      all.push(...page);
      if (page.length < SUPABASE_PAGE) return all.map((row) => T.decode(table, row) as R);
    }
  };
  return {
    async listExecutions({ offset, limit, task }) {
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
    async listTasks() {
      // Only each execution's task, so this stays small.
      return countTasks(await rows<{ task: string }>("executions", "select=task"));
    },
    async getExecution(id) {
      const eq = `execution_id=eq.${encodeURIComponent(id)}`;
      const [summaries, runs, permutations, parameters, turns, tokenCosts, measures] = await Promise.all([
        rows<{ summary: ExecutionPage["summary"] }>("execution_summaries", `select=summary&${eq}`),
        rowsOf<ContainerRunRow>(T.containerRuns, "container_runs", id, "permutation,iteration"),
        rowsOf<PermutationRow>(T.permutations, "permutations", id, "permutation"),
        rowsOf<ParameterRow>(T.permutationParameters, "permutation_parameters", id, "permutation,axis"),
        rowsOf<TurnRow>(T.turns, "turns", id, "container_run_id,turn"),
        rowsOf<TokenCostRow>(T.tokenCosts, "token_costs", id, "container_run_id,model"),
        rowsOf<MeasureRow>(T.measures, "measures", id, "container_run_id,pass,measurement"),
      ]);
      const [saved] = summaries;
      if (saved === undefined) throw new Error(`No summary saved for execution ${id}: it's still running, or ran before summaries were saved. Run \`thunderjar remeasure ${id}\` to save one.`);
      return { summary: saved.summary, containerRuns: containerRunsFromTables({ runs, permutations, parameters, turns, tokenCosts, measures }) };
    },
    // Supabase has only the run data, not the project's config.
    getTask: async (task) => ({ task }),
  };
}

/** How the page should read its data, as its server's `view-config.json` says. */
export type ViewConfig = { source: "api" } | ({ source: "supabase" } & SupabaseConfig);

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
    listExecutions: (query) => cached(`executions:${JSON.stringify([query.offset, query.limit, query.task])}`, () => source.listExecutions(query)),
    listTasks: () => cached("tasks", () => source.listTasks()),
    getExecution: (id) => cached(`execution:${id}`, () => source.getExecution(id)),
    getTask: (task) => cached(`task:${task}`, () => source.getTask(task)),
    prefetch: (load) => void load(self).catch(() => {}),
  };
  return self;
}

/** The data source `config` names, cached. */
export const dataSourceFor = (config: ViewConfig): CachedDataSource => cachedDataSource(config.source === "supabase" ? supabaseDataSource(config) : apiDataSource());

export const DataSourceContext = createContext<ViewDataSource>(apiDataSource());

/** Loads ahead what `load` asks for, if the data source caches; otherwise does nothing. */
export function usePrefetch(): (load: (source: ViewDataSource) => Promise<unknown>) => void {
  const source = useContext(DataSourceContext);
  return (load) => {
    if ("prefetch" in source) (source as CachedDataSource).prefetch(load);
  };
}

export const useDataSource = () => useContext(DataSourceContext);
