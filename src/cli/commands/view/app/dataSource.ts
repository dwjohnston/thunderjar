// Where the viewer's app gets its data. The app asks a ViewDataSource, never a URL, so the same app
// can read from `thunderjar view`'s JSON API locally, or from elsewhere when it's deployed. Nothing
// here reaches the network or the clock itself: main.tsx builds what does, and passes it in.
import { createContext, useContext } from "react";
import { countTasks, executionPage, type ExecutionPage, type ExecutionsQuery, type ExecutionSummary, type Page, type TaskCount, taskInfo, type TaskInfo } from "../../../../domain/viewData.ts";
import type { Clock } from "../../../../services/Clock/Clock.ts";
import type { Http } from "../../../../services/Http/Http.ts";
import type { SupabaseReader } from "../../../../services/RunDataStore/supabaseReader.ts";

export interface ViewDataSource {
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
}

/** Reads `thunderjar view`'s JSON API with `http`, served at `base`, by default the page's own server. */
export function apiDataSource(http: Http, base = ""): ViewDataSource {
  /** The JSON at `url`, or an Error with the API's `error` message. */
  const getJson = async <T>(url: string): Promise<T> => {
    const res = await http.fetch(url);
    const body = await res.json();
    if (!res.ok) throw new Error(body.error ?? res.statusText);
    return body as T;
  };
  return {
    listExecutions: ({ offset, limit, task }) => {
      const params = new URLSearchParams({ offset: String(offset), limit: String(limit), ...(task !== undefined && { task }) });
      return getJson(`${base}/api/executions?${params}`);
    },
    listTasks: () => getJson(`${base}/api/tasks`),
    getExecution: (id, metricsHash) =>
      getJson(`${base}/api/executions/${encodeURIComponent(id)}${metricsHash === undefined ? "" : `?metricsHash=${encodeURIComponent(metricsHash)}`}`),
    getTask: (task) => getJson(`${base}/api/tasks/${encodeURIComponent(task)}`),
  };
}

/**
 * Reads a store through `reader`, with no server between: an execution's summary is worked out
 * here, from the store's metric values and definitions, as `thunderjar view`'s server does.
 */
export function readerDataSource(reader: SupabaseReader): ViewDataSource {
  return {
    listExecutions: (query) => reader.executionsPage(query),
    listTasks: async () => countTasks(await reader.executionTasks()),
    async getExecution(id, metricsHash) {
      const page = await executionPage(reader, id, metricsHash);
      if (page === undefined) throw new Error(`No execution ${id} recorded.`);
      return page;
    },
    getTask: (task) => taskInfo(reader, task),
  };
}

/** A data source that also loads ahead, e.g. when a link is hovered, so the click finds it loaded. */
export type CachedDataSource = ViewDataSource & { prefetch(load: (source: ViewDataSource) => Promise<unknown>): void };

/**
 * `source`, each answer kept for `ttlMs` by `clock` and shared by whoever asks for it meanwhile, so a hover's
 * prefetch and the click after it make one request. A failed answer isn't kept.
 */
export function cachedDataSource(source: ViewDataSource, clock: Pick<Clock, "now">, ttlMs = 30_000): CachedDataSource {
  const cache = new Map<string, { at: number; answer: Promise<unknown> }>();
  const cached = <T>(key: string, ask: () => Promise<T>): Promise<T> => {
    const hit = cache.get(key);
    if (hit && clock.now() - hit.at < ttlMs) return hit.answer as Promise<T>;
    const answer = ask();
    cache.set(key, { at: clock.now(), answer });
    answer.catch(() => cache.get(key)?.answer === answer && cache.delete(key));
    return answer;
  };
  const self: CachedDataSource = {
    listExecutions: (query) => cached(`executions:${JSON.stringify([query.offset, query.limit, query.task])}`, () => source.listExecutions(query)),
    listTasks: () => cached("tasks", () => source.listTasks()),
    getExecution: (id, metricsHash) => cached(`execution:${id}:${metricsHash ?? ""}`, () => source.getExecution(id, metricsHash)),
    getTask: (task) => cached(`task:${task}`, () => source.getTask(task)),
    prefetch: (load) => void load(self).catch(() => {}),
  };
  return self;
}

/** Every read rejects: the context's value until main.tsx, a story or a test provides a data source. */
const noDataSource: ViewDataSource = {
  listExecutions: () => Promise.reject(new Error("No data source was provided.")),
  listTasks: () => Promise.reject(new Error("No data source was provided.")),
  getExecution: () => Promise.reject(new Error("No data source was provided.")),
  getTask: () => Promise.reject(new Error("No data source was provided.")),
};

export const DataSourceContext = createContext<ViewDataSource>(noDataSource);

/** Loads ahead what `load` asks for, if the data source caches; otherwise does nothing. */
export function usePrefetch(): (load: (source: ViewDataSource) => Promise<unknown>) => void {
  const source = useContext(DataSourceContext);
  return (load) => {
    if ("prefetch" in source) (source as CachedDataSource).prefetch(load);
  };
}

export const useDataSource = () => useContext(DataSourceContext);
