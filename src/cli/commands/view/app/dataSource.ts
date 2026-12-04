// Where the viewer's app gets its data. The app asks a ViewDataSource, never a URL, so the same app
// can read from `thunderjar view`'s JSON API locally, or from elsewhere when it's deployed.
import { createContext, useContext } from "react";
import type { ContainerRunRecord, ExecutionRecord } from "../../../../store/runDataStore.ts";
import type { RunTotals } from "../../../format.ts";
import type { ExecutionPage, ExecutionSummary, TaskInfo } from "../view.ts";

export interface ViewDataSource {
  /** Every execution, newest first. */
  listExecutions(): Promise<ExecutionSummary[]>;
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
    listExecutions: () => getJson(`${base}/api/executions`),
    getExecution: (id) => getJson(`${base}/api/executions/${encodeURIComponent(id)}`),
    getTask: (task) => getJson(`${base}/api/tasks/${encodeURIComponent(task)}`),
  };
}

/** Where a Supabase project's Data API is, and the viewer schema to read, as `view-config.json` gives it. */
export type SupabaseConfig = { url: string; anonKey: string; schema: string };

/**
 * Reads the read-only views in `schema` through the Supabase Data API at `url`, as the anon role.
 * The schema must be exposed, and granted to anon: see the tj-config skill.
 */
export function supabaseDataSource({ url, anonKey, schema }: SupabaseConfig): ViewDataSource {
  const rows = async <T>(view: string, query: string): Promise<T[]> => {
    const res = await fetch(`${url.replace(/\/$/, "")}/rest/v1/${view}?${query}`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, "Accept-Profile": schema },
    });
    const body = await res.json();
    if (!res.ok) throw new Error(`Supabase: ${body.message ?? res.statusText}${body.hint ? ` (${body.hint})` : ""}`);
    return body as T[];
  };
  return {
    async listExecutions() {
      const executions = await rows<{ record: ExecutionRecord; totals: RunTotals | null }>("executions", "select=record,totals&order=execution_id.desc");
      // Totals are saved with the summary, when the execution finishes.
      const none: RunTotals = { runs: 0, withTokens: 0, withCost: 0 };
      return executions.map(({ record, totals }) => ({ ...record, totals: totals ?? none }));
    },
    async getExecution(id) {
      const eq = `execution_id=eq.${encodeURIComponent(id)}`;
      const [summaries, runs] = await Promise.all([
        rows<{ summary: ExecutionPage["summary"] }>("execution_summaries", `select=summary&${eq}`),
        rows<{ record: ContainerRunRecord }>("container_runs", `select=record&${eq}&order=permutation,iteration`),
      ]);
      const [saved] = summaries;
      if (saved === undefined) throw new Error(`No summary saved for execution ${id}: it's still running, or ran before summaries were saved. Run \`thunderjar remeasure ${id}\` to save one.`);
      return { summary: saved.summary, containerRuns: runs.map(({ record }) => record) };
    },
    // Supabase has only the run data, not the project's config.
    getTask: async (task) => ({ task }),
  };
}

/** How the page should read its data, as its server's `view-config.json` says. */
export type ViewConfig = { source: "api" } | ({ source: "supabase" } & SupabaseConfig);

/** The data source `config` names. */
export const dataSourceFor = (config: ViewConfig): ViewDataSource => (config.source === "supabase" ? supabaseDataSource(config) : apiDataSource());

export const DataSourceContext = createContext<ViewDataSource>(apiDataSource());

export const useDataSource = () => useContext(DataSourceContext);
