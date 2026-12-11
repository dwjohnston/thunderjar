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

// `thunderjar view`: a local web page for browsing the run data store. A server answers a small
// JSON API from the store, and serves a client-rendered React app that reads it. The store is
// read afresh on each request, so a reload shows runs recorded since the page opened.
import { ConfigError } from "../../domain/config/problems.ts";
import { loadProjectConfig } from "../../domain/config/projectConfig.ts";
import { findThunderjarRoot } from "../../domain/config/projectFiles.ts";
import { countTasks, executionPage, executionsQuery, taskInfo, type ViewConfig, viewerSchemaOf } from "../../domain/viewData.ts";
import type { StaticRoute } from "../../services/HttpServer/HttpServer.ts";
import { RunDataStoreError } from "../../services/RunDataStore/RunDataStore.ts";
import type { SupabaseConfig } from "../../services/RunDataStore/supabaseReader.ts";
import type { Services } from "../../services/Services.ts";

export const DEFAULT_PORT = 4300;

export type ViewOptions = {
  /** The port to serve on, 0 for any free one. */
  port: number;
  /** The viewer's page, served at `/`. */
  page: StaticRoute;
  /** The folder of the run data store, if it isn't the config's: then no project is needed. */
  dataDir?: string;
  /** Serve only the page, which reads the postgresStore's viewer schema from Supabase itself. */
  supabase?: boolean;
  /** Rebuild the page when its files change, and reload it. */
  dev?: boolean;
};

/** What `read` returns, as JSON, or the store's error as a 500. */
async function json(read: () => Promise<unknown>): Promise<Response> {
  try {
    const body = await read();
    return body instanceof Response ? body : Response.json(body);
  } catch (error) {
    if (error instanceof ConfigError) return Response.json({ error: error.message }, { status: 500 });
    if (!(error instanceof RunDataStoreError)) throw error;
    return Response.json({ error: `Can't read ${error.path}: ${error.message}` }, { status: 500 });
  }
}

const notFound = () => new Response("Not found.", { status: 404 });

/**
 * Answers the viewer's JSON API from the store. An execution's metrics are the store's, as `show`
 * gives them: no project code is read.
 *
 *   GET /api/executions?offset&limit&task       a Page of ExecutionSummary, newest first
 *   GET /api/executions/:id?metricsHash         an ExecutionPage, of the group metricsHash names or the newest, or a 404
 *   GET /api/tasks                              every TaskCount
 *   GET /api/tasks/:task                        a TaskInfo
 *
 * Only a page's executions have their container runs read, for their totals.
 */
export function viewApi({ runDataStore: store }: Pick<Services, "runDataStore">): (request: Request) => Promise<Response> {
  return async (request) => {
    const url = new URL(request.url);
    const [, api, list, item, ...more] = url.pathname.split("/").map(decodeURIComponent);
    if (api !== "api") return notFound();
    if (more.length === 0 && item === undefined) {
      if (list === "executions") return json(() => store.executionsPage(executionsQuery(url)));
      if (list === "tasks") return json(async () => countTasks(await store.listExecutions()));
    }
    if (more.length === 0 && item) {
      if (list === "executions") {
        return json(async () => (await executionPage(store, item, url.searchParams.get("metricsHash") ?? undefined)) ?? Response.json({ error: `No execution ${item} recorded.` }, { status: 404 }));
      }
      if (list === "tasks") return json(() => taskInfo(store, item));
    }
    return Response.json({ error: "Not found." }, { status: 404 });
  };
}

/** The Supabase project the page reads, from SUPABASE_URL and SUPABASE_ANON_KEY, and the project's postgresStore's viewer schema. */
async function supabaseConfig(root: string, deps: Pick<Services, "fs" | "moduleLoader" | "env">): Promise<SupabaseConfig> {
  const { runDataStore } = await loadProjectConfig(deps, root);
  if (runDataStore.kind !== "postgres") throw new ConfigError("view --supabase reads a postgresStore's viewer schema, but the run data store is a SQLite file.");
  const { SUPABASE_URL: url, SUPABASE_ANON_KEY: anonKey } = deps.env.variables;
  if (!url || !anonKey) {
    throw new ConfigError("view --supabase needs SUPABASE_URL and SUPABASE_ANON_KEY: the project's URL and its anon (publishable) key, from its API settings in Supabase.");
  }
  return { url, anonKey, schema: viewerSchemaOf(runDataStore.schema) };
}

/**
 * Serves the viewer on `port` until Ctrl+C, then stops the server and returns the exit code: 130,
 * or 143 for SIGTERM. It needs the project's `.thunderjar/` folder, in the working directory or
 * above it, for its config, unless given `dataDir`: without one it throws a ConfigError.
 *
 * With `supabase`, the server has no API: the browser reads the data from Supabase itself.
 */
export async function view(
  { port, page, dataDir, supabase = false, dev = false }: ViewOptions,
  deps: Pick<Services, "fs" | "moduleLoader" | "env" | "runDataStore" | "runDataStoreLocation" | "httpServer" | "interrupts" | "displayer">,
): Promise<number> {
  const root = supabase || dataDir === undefined ? await findThunderjarRoot(deps, deps.env.cwd) : undefined;
  const config: ViewConfig = supabase ? { source: "supabase", ...(await supabaseConfig(root!, deps)) } : { source: "api" };
  const where = config.source === "supabase" ? `the ${config.schema} schema at ${config.url}` : await deps.runDataStoreLocation();

  const stopListening = deps.interrupts.listen();
  const server = deps.httpServer.serve({
    port,
    dev,
    static: { "/": page, "/view-config.json": Response.json(config) },
    fetch: config.source === "supabase" ? notFound : viewApi(deps),
  });
  const paint = deps.displayer.paint();
  deps.displayer.print(`${paint.dim("Viewing")} ${paint.cyan(where)}`);
  deps.displayer.print(`${paint.dim("Open")} ${paint.bold(paint.cyan(String(server.url)))}`);

  const { forceQuit } = deps.interrupts;
  if (!forceQuit.aborted) await new Promise<void>((resolve) => forceQuit.addEventListener("abort", () => resolve(), { once: true }));
  await server.stop();
  stopListening();
  return forceQuit.reason === "SIGTERM" ? 143 : 130;
}
