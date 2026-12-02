// Where the viewer's app gets its data. The app asks a ViewDataSource, never a URL, so the same app
// can read from `thunderjar view`'s JSON API locally, or from elsewhere when it's deployed.
import { createContext, useContext } from "react";
import type { ExecutionPage, ExecutionSummary } from "../view.ts";

export interface ViewDataSource {
  /** Every execution, newest first. */
  listExecutions(): Promise<ExecutionSummary[]>;
  /** One execution and its container runs. Rejects with a readable message if there's none. */
  getExecution(id: string): Promise<ExecutionPage>;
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
  };
}

export const DataSourceContext = createContext<ViewDataSource>(apiDataSource());

export const useDataSource = () => useContext(DataSourceContext);
