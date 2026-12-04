// `thunderjar view`: a local web page for browsing the run data store. A Bun server answers a small
// JSON API from the store, and serves a client-rendered React app that reads it. The store is
// read afresh on each request, so a reload shows runs recorded since the page opened.
import { Command, Option } from "commander";
import { ConfigError, findThunderjarRoot } from "../../../config/loader.ts";
import { loadMeasurements, type Measurement } from "../../../config/measurements.ts";
import { loadTaskDescription } from "../../../config/taskDescription.ts";
import { type ExecutionSummary as Summary, summariseExecution } from "../../../execution/executionSummary.ts";
import { type ContainerRunRecord, type ExecutionRecord, type RunDataStore, RunDataStoreError } from "../../../store/runDataStore.ts";
import { painter } from "../../colour.ts";
import { reportingConfigErrors } from "../../configErrors.ts";
import { type RunTotals, runTotals } from "../../format.ts";
import { dataDirOption, openStore } from "../../dataDir.ts";
import app from "./app/index.html";
import { print } from "../../output.ts";
import { loadProjectConfig } from "../../../config/projectConfig.ts";
import { viewerSchema } from "../../../services/RunDataStore/migrations.ts";
import type { SupabaseConfig, ViewConfig } from "./app/dataSource.ts";
import { countTasks } from "./app/tasks.ts";

export const DEFAULT_PORT = 4300;

/** An execution as the list shows it: its record, and its container runs' tokens and cost. */
export type ExecutionSummary = ExecutionRecord & { totals: RunTotals };

/** One execution as its page shows it: its summary, as `show --json` prints it, and its container runs. */
export type ExecutionPage = { summary: Summary; containerRuns: ContainerRunRecord[] };

/** The measurements of `task`, as declared today. */
export type MeasurementsOf = (task: string) => Promise<Measurement[]>;

/** The description of `task`, its `description.md` as it is today, or undefined if it has none. */
export type DescriptionOf = (task: string) => Promise<string | undefined>;

/** A task as its row shows it, from the project's config. */
export type TaskInfo = { task: string; description?: string };

/** A task and how many executions ran it, as the Tasks tab lists it. */
export type TaskCount = { task: string; executions: number };

/** One page of a list, and how many items the whole list has. */
export type Page<T> = { items: T[]; total: number };

/** Which page of executions to list: `limit` of them from `offset`, of `task` only if given. */
export type ExecutionsQuery = { offset: number; limit: number; task?: string };

export const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 200;

/** The executions query in `url`'s search params, defaulting to the first page. */
export function executionsQuery(url: URL): ExecutionsQuery {
  const int = (name: string, fallback: number) => {
    const n = Number(url.searchParams.get(name) ?? fallback);
    return Number.isInteger(n) && n >= 0 ? n : fallback;
  };
  const task = url.searchParams.get("task") ?? undefined;
  return { offset: int("offset", 0), limit: Math.min(int("limit", DEFAULT_PAGE_SIZE) || DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE), ...(task && { task }) };
}


/** What `read` returns, as JSON: a Response as it is, or the store's or the task's config error as a 500. */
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

/**
 * Serves the viewer of `store` on `port`, 0 for any free one. An execution's measures are
 * aggregated by `measurementsOf` its task, the project's as declared today, as `show` does.
 *
 *   GET /                                       the app
 *   GET /api/executions?offset&limit&task       a Page of ExecutionSummary, newest first
 *   GET /api/executions/:id                     an ExecutionPage, or a 404
 *   GET /api/tasks                              every TaskCount
 *   GET /api/tasks/:task                        a TaskInfo, from `descriptionOf`
 *
 * Only a page's executions have their container runs read, for their totals.
 */
export function startViewServer(store: RunDataStore, port: number, measurementsOf: MeasurementsOf, descriptionOf: DescriptionOf, dev = false) {
  return Bun.serve({
    port,
    development: dev && { hmr: true },
    routes: {
      "/": app,
      "/view-config.json": Response.json({ source: "api" } satisfies ViewConfig),
      "/api/executions": (req) =>
        json(async (): Promise<Page<ExecutionSummary>> => {
          const { offset, limit, task } = executionsQuery(new URL(req.url));
          const all = await store.listExecutions();
          const matching = task === undefined ? all : all.filter((e) => e.task === task);
          const items = await Promise.all(
            matching
              .slice(offset, offset + limit)
              .map(async (e): Promise<ExecutionSummary> => ({ ...e, totals: runTotals(await store.containerRunsOf(e.executionId)) })),
          );
          return { items, total: matching.length };
        }),
      "/api/tasks": () => json(async () => countTasks(await store.listExecutions())),
      "/api/executions/:id": (req) =>
        json(async () => {
          const { id } = req.params;
          const execution = (await store.listExecutions()).find((e) => e.executionId === id);
          if (execution === undefined) return Response.json({ error: `No execution ${id} recorded.` }, { status: 404 });
          const containerRuns = await store.containerRunsOf(id);
          const page: ExecutionPage = { summary: summariseExecution(execution, containerRuns, await measurementsOf(execution.task)), containerRuns };
          return page;
        }),
      "/api/tasks/:task": (req) =>
        json(async () => {
          const { task } = req.params;
          const description = await descriptionOf(task);
          return { task, ...(description !== undefined && { description }) } satisfies TaskInfo;
        }),
      "/api/*": () => Response.json({ error: "Not found." }, { status: 404 }),
    },
    fetch: () => new Response("Not found.", { status: 404 }),
  });
}

/**
 * Serves only the viewer's page on `port`, 0 for any free one: the browser reads the data from
 * Supabase itself, as `config` says, never from this server.
 */
export function startSupabaseViewServer(config: SupabaseConfig, port: number, dev = false) {
  return Bun.serve({
    port,
    development: dev && { hmr: true },
    routes: {
      "/": app,
      "/view-config.json": Response.json({ source: "supabase", ...config } satisfies ViewConfig),
    },
    fetch: () => new Response("Not found.", { status: 404 }),
  });
}

/** The Supabase project the page reads, from SUPABASE_URL and SUPABASE_ANON_KEY, and the project's postgresStore's viewer schema. */
async function supabaseConfig(root: string): Promise<SupabaseConfig> {
  const { runDataStore } = await loadProjectConfig(root);
  if (runDataStore.kind !== "postgres") throw new ConfigError("view --supabase reads a postgresStore's viewer schema, but the run data store is a SQLite file.");
  const url = Bun.env.SUPABASE_URL;
  const anonKey = Bun.env.SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new ConfigError("view --supabase needs SUPABASE_URL and SUPABASE_ANON_KEY: the project's URL and its anon (publishable) key, from its API settings in Supabase.");
  }
  return { url, anonKey, schema: viewerSchema(runDataStore.schema) };
}

/**
 * Serves the viewer on `port`. Like `show`, it needs the project's `.thunderjar/` folder, in `cwd`
 * or above it, for the measurements that aggregate an execution's measures, even with `dataDir`.
 * With `dev`, Bun rebuilds the app when its files change and reloads the page.
 */
async function view(cwd: string, port: number, dataDir?: string, supabase = false, dev = false): Promise<void> {
  const root = await findThunderjarRoot(cwd);
  if (supabase) {
    const config = await supabaseConfig(root);
    process.chdir(import.meta.dir); // as below
    const server = startSupabaseViewServer(config, port, dev);
    const paint = painter();
    print(`${paint.dim("Viewing")} ${paint.cyan(`the ${config.schema} schema at ${config.url}`)}`);
    print(`${paint.dim("Open")} ${paint.bold(paint.cyan(String(server.url)))}`);
    return;
  }
  const { store, where } = await openStore(cwd, dataDir, root);
  // Built into dist/, Bun finds the app's files relative to the working directory rather than to
  // the bundle, on every request. So serve from the bundle's folder. The store's path is absolute.
  process.chdir(import.meta.dir);
  const server = startViewServer(store, port, (task) => loadMeasurements(root, task), (task) => loadTaskDescription(root, task), dev);
  const paint = painter();
  print(`${paint.dim("Viewing")} ${paint.cyan(where)}`);
  print(`${paint.dim("Open")} ${paint.bold(paint.cyan(String(server.url)))}`);
}

export function createViewCommand(): Command {
  return new Command("view")
    .description("Start a local web page for browsing the executions and container runs in the run data store. Runs until stopped.")
    .addOption(dataDirOption())
    .addOption(
      new Option(
        "--supabase",
        "serve only the page, which reads the postgresStore's read-only viewer schema from Supabase as the anon role, with SUPABASE_URL and SUPABASE_ANON_KEY",
      ).conflicts("dataDir"),
    )
    // For working on the viewer itself, via `bun run view:dev`: hidden from users.
    .addOption(new Option("--dev", "rebuild the app and reload the page when its files change").hideHelp())
    .addOption(new Option("--port <port>", "the port to serve on, 0 for any free one").default(DEFAULT_PORT).argParser((value) => {
      const port = Number(value);
      if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`Invalid port: ${value}`);
      return port;
    }))
    .action(
      reportingConfigErrors(async (options: { dataDir?: string; port: number; supabase?: boolean; dev?: boolean }) => {
        await view(process.cwd(), options.port, options.dataDir, options.supabase, options.dev);
      }),
    );
}
