// `thunderjar view`: a local web page for browsing the run data store. A Bun server answers a small
// JSON API from the store, and serves a client-rendered React app that reads it. The store is
// read afresh on each request, so a reload shows runs recorded since the page opened.
import { Command, Option } from "commander";
import { ConfigError, findThunderjarRoot } from "../../../config/loader.ts";
import { type ExecutionSummary as Summary, summariseExecution } from "../../../execution/executionSummary.ts";
import { storedScoresOf } from "../show/show.ts";
import { type ContainerRunRecord, type ExecutionRecord, type RunDataStore, RunDataStoreError } from "../../../store/runDataStore.ts";
import { painter } from "../../colour.ts";
import { reportingConfigErrors } from "../../configErrors.ts";
import type { RunTotals } from "../../format.ts";
import { dataDirOption, openStore } from "../../dataDir.ts";
import app from "./app/index.html";
import { print } from "../../output.ts";
import { loadProjectConfig } from "../../../config/projectConfig.ts";
import { viewerSchema } from "../../../services/RunDataStore/migrations.ts";
import type { SupabaseConfig, ViewConfig } from "./app/dataSource.ts";
import { countTasks } from "./app/tasks.ts";
import { type TaskRuns, taskMetrics, taskRunsOf } from "./app/taskRuns.ts";

export const DEFAULT_PORT = 4300;

/** An execution as the list shows it: its record, and its container runs' tokens and cost. */
export type ExecutionSummary = ExecutionRecord & { totals: RunTotals };

/** One execution as its page shows it: its summary, as `show --json` prints it, and its container runs. */
export type ExecutionPage = { summary: Summary; containerRuns: ContainerRunRecord[] };

/** A task as its row shows it: its description, as the store has it from its last scoring. */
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
 * Serves the viewer of `store` on `port`, 0 for any free one. An execution's metrics are the
 * store's, as `show` gives them: no project code is read.
 *
 *   GET /                                       the app
 *   GET /api/executions?offset&limit&task       a Page of ExecutionSummary, newest first
 *   GET /api/executions/:id?metricsHash         an ExecutionPage, of the group metricsHash names or the newest, or a 404
 *   GET /api/tasks                              every TaskCount
 *   GET /api/tasks/:task                        a TaskInfo
 *   GET /api/tasks/:task/runs                   TaskRuns: every container run of the task, from every execution
 *
 * Only a page's executions have their container runs read, for their totals.
 */
export function startViewServer(store: RunDataStore, port: number, dev = false) {
  return Bun.serve({
    port,
    development: dev && { hmr: true },
    routes: {
      "/": app,
      "/view-config.json": Response.json({ source: "api" } satisfies ViewConfig),
      "/api/executions": (req) =>
        json(async (): Promise<Page<ExecutionSummary>> => {
          return store.executionsPage(executionsQuery(new URL(req.url)));
        }),
      "/api/tasks": () => json(async () => countTasks(await store.listExecutions())),
      "/api/executions/:id": (req) =>
        json(async () => {
          const { id } = req.params;
          const execution = await store.getExecution(id);
          if (execution === undefined) return Response.json({ error: `No execution ${id} recorded.` }, { status: 404 });
          const containerRuns = await store.containerRunsOf(id);
          const stored = await storedScoresOf(store, execution, new URL(req.url).searchParams.get("metricsHash") ?? undefined);
          const page: ExecutionPage = { summary: summariseExecution(execution, containerRuns, stored), containerRuns };
          return page;
        }),
      "/api/tasks/:task": (req) =>
        json(async () => {
          const { task } = req.params;
          const { description } = await store.comparisonOf(task);
          return { task, ...(description !== undefined && { description }) } satisfies TaskInfo;
        }),
      "/api/tasks/:task/runs": (req) => json(() => readTaskRuns(store, req.params.task)),
      "/api/*": () => Response.json({ error: "Not found." }, { status: 404 }),
    },
    fetch: () => new Response("Not found.", { status: 404 }),
  });
}

/**
 * Every container run of `task`, from each of its executions, newest first, with its current
 * scores, and the metrics of each of the task's groups of runs: the newest group's definition of a
 * metric defined in several.
 */
export async function readTaskRuns(store: RunDataStore, task: string): Promise<TaskRuns> {
  const executions = (await store.listExecutions()).filter((e) => e.task === task);
  const [comparison, each] = await Promise.all([
    store.comparisonOf(task),
    Promise.all(executions.map(async (e) => ({ runs: await store.containerRunsOf(e.executionId), scores: await store.scoresOf(e.executionId) }))),
  ]);
  const groups = await Promise.all(comparison.groups.map((g) => store.comparisonOf(task, g.metricsHash)));
  return taskRunsOf(
    task,
    comparison.description,
    each.flatMap((e) => e.runs),
    each.flatMap((e) => e.scores),
    taskMetrics(groups.flatMap((g) => g.metrics)),
  );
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
  const { project, runDataStore } = await loadProjectConfig(root);
  if (runDataStore.kind !== "postgres") throw new ConfigError("view --supabase reads a postgresStore's viewer schema, but the run data store is a SQLite file.");
  const url = Bun.env.SUPABASE_URL;
  const anonKey = Bun.env.SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new ConfigError("view --supabase needs SUPABASE_URL and SUPABASE_ANON_KEY: the project's URL and its anon (publishable) key, from its API settings in Supabase.");
  }
  return { url, anonKey, schema: viewerSchema(runDataStore.schema), project };
}

/**
 * Serves the viewer on `port`. It needs the project's `.thunderjar/` folder, in `cwd` or above it,
 * for its config, unless given `dataDir`.
 * With `dev`, Bun rebuilds the app when its files change and reloads the page.
 */
async function view(cwd: string, port: number, dataDir?: string, supabase = false, dev = false): Promise<void> {
  const root = supabase || dataDir === undefined ? await findThunderjarRoot(cwd) : undefined;
  if (supabase) {
    const config = await supabaseConfig(root!);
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
  const server = startViewServer(store, port, dev);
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
