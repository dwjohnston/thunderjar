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
import { containerRunId } from "../../../execution/containerRunId.ts";
import { withoutResultText } from "./app/resultLeftOut.ts";
import { countTasks } from "./app/tasks.ts";
import { type TaskRuns, taskMetrics, taskRunsOf } from "./app/taskRuns.ts";

export const DEFAULT_PORT = 4300;

/** The environment variable that, set to `1`, has the viewer show every project in the store, with a selector, not only the config's. */
export const VIEW_ALL_PROJECTS_ENV = "THUNDERJAR_VIEW_ALL_PROJECTS";

/** Whether `env` asks the viewer to show every project. */
export const viewsAllProjects = (env: Record<string, string | undefined>) => env[VIEW_ALL_PROJECTS_ENV] === "1";

/**
 * How the viewer shows projects: with `all`, every project in the store, picked by a selector, the
 * store's own `project` first; without, only the store's own.
 */
export type ViewProjects = { all: boolean; project?: string };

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
 *   GET /api/projects                           every project in the store, by name, with `projects.all`; else a 404
 *
 * With `projects.all`, each `/api/` route but `/api/projects` reads the project its `?project=`
 * names, or else the store's own. Without, `?project=` is ignored. Only a page's executions have
 * their container runs read, for their totals.
 */
export function startViewServer(ownStore: RunDataStore, port: number, dev = false, projects: ViewProjects = { all: false }) {
  /** The store of the project `req` asks for, if every project may be shown, else the store's own. */
  const storeFor = (req: Request) => {
    const project = projects.all ? new URL(req.url).searchParams.get("project") : null;
    return project ? ownStore.forProject(project) : ownStore;
  };
  const config: ViewConfig = { source: "api", ...(projects.all && { allProjects: true }), ...(projects.project !== undefined && { project: projects.project }) };
  return Bun.serve({
    port,
    development: dev && { hmr: true },
    routes: {
      "/": app,
      "/view-config.json": Response.json(config),
      "/api/projects": () =>
        projects.all
          ? json(async () => projectsList(await ownStore.listProjects(), projects.project))
          : Response.json({ error: `Only this project's runs are shown: set ${VIEW_ALL_PROJECTS_ENV}=1 to show every project's.` }, { status: 404 }),
      "/api/executions": (req) =>
        json(async (): Promise<Page<ExecutionSummary>> => {
          return storeFor(req).executionsPage(executionsQuery(new URL(req.url)));
        }),
      "/api/tasks": (req) => json(async () => countTasks(await storeFor(req).listExecutions())),
      "/api/executions/:id": (req) =>
        json(async () => {
          const { id } = req.params;
          const store = storeFor(req);
          const execution = await store.getExecution(id);
          if (execution === undefined) return Response.json({ error: `No execution ${id} recorded.` }, { status: 404 });
          const containerRuns = await store.containerRunsOf(id);
          const stored = await storedScoresOf(store, execution, new URL(req.url).searchParams.get("metricsHash") ?? undefined);
          const page: ExecutionPage = { summary: summariseExecution(execution, containerRuns, stored), containerRuns: containerRuns.map(withoutResultText) };
          return page;
        }),
      "/api/executions/:id/runs/:run/reply": (req) =>
        json(async () => {
          const { id, run } = req.params;
          const found = (await storeFor(req).containerRunsOf(id)).find((r) => containerRunId(r) === run);
          if (found === undefined) return Response.json({ error: `No container run ${run} recorded.` }, { status: 404 });
          return found.reply === undefined ? {} : { reply: found.reply };
        }),
      "/api/tasks/:task": (req) =>
        json(async () => {
          const { task } = req.params;
          const { description } = await storeFor(req).comparisonOf(task);
          return { task, ...(description !== undefined && { description }) } satisfies TaskInfo;
        }),
      "/api/tasks/:task/runs": (req) => json(() => readTaskRuns(storeFor(req), req.params.task)),
      "/api/*": () => Response.json({ error: "Not found." }, { status: 404 }),
    },
    fetch: () => new Response("Not found.", { status: 404 }),
  });
}

/** The projects to pick from: those in the store, and `own`, the config's, though it has no runs yet, by name. */
export const projectsList = (inStore: string[], own?: string): string[] => [...new Set([...inStore, ...(own === undefined ? [] : [own])])].sort();

/**
 * Every container run of `task`, from each of its executions, newest first, with its current
 * scores, and the metrics of each of the task's groups of runs: the newest group's definition of a
 * metric defined in several.
 */
export async function readTaskRuns(store: RunDataStore, task: string): Promise<TaskRuns> {
  // Read by task, not per execution: each read is a round trip to a remote Postgres.
  const [comparison, runs, scores] = await Promise.all([store.comparisonOf(task), store.containerRunsOfTask(task), store.scoresOfTask(task)]);
  const groups = await Promise.all(comparison.groups.map((g) => store.comparisonOf(task, g.metricsHash)));
  return taskRunsOf(task, comparison.description, runs, scores, taskMetrics(groups.flatMap((g) => g.metrics)));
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
async function supabaseConfig(root: string, allProjects: boolean): Promise<SupabaseConfig> {
  const { project, runDataStore } = await loadProjectConfig(root);
  if (runDataStore.kind !== "postgres") throw new ConfigError("view --supabase reads a postgresStore's viewer schema, but the run data store is a SQLite file.");
  const url = Bun.env.SUPABASE_URL;
  const anonKey = Bun.env.SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new ConfigError("view --supabase needs SUPABASE_URL and SUPABASE_ANON_KEY: the project's URL and its anon (publishable) key, from its API settings in Supabase.");
  }
  return { url, anonKey, schema: viewerSchema(runDataStore.schema), project, ...(allProjects && { allProjects: true }) };
}

/**
 * Serves the viewer on `port`. It needs the project's `.thunderjar/` folder, in `cwd` or above it,
 * for its config, unless given `dataDir`.
 * With `dev`, Bun rebuilds the app when its files change and reloads the page.
 */
async function view(cwd: string, port: number, dataDir?: string, supabase = false, dev = false, allProjects = false): Promise<void> {
  const root = supabase || dataDir === undefined ? await findThunderjarRoot(cwd) : undefined;
  if (supabase) {
    const config = await supabaseConfig(root!, allProjects);
    process.chdir(import.meta.dir); // as below
    const server = startSupabaseViewServer(config, port, dev);
    const paint = painter();
    print(`${paint.dim("Viewing")} ${paint.cyan(`the ${config.schema} schema at ${config.url}`)}${allProjects ? paint.dim(", every project") : ""}`);
    print(`${paint.dim("Open")} ${paint.bold(paint.cyan(String(server.url)))}`);
    return;
  }
  const { store, where, project } = await openStore(cwd, dataDir, root);
  // Built into dist/, Bun finds the app's files relative to the working directory rather than to
  // the bundle, on every request. So serve from the bundle's folder. The store's path is absolute.
  process.chdir(import.meta.dir);
  const server = startViewServer(store, port, dev, { all: allProjects, ...(project !== undefined && { project }) });
  const paint = painter();
  print(`${paint.dim("Viewing")} ${paint.cyan(where)}${allProjects ? paint.dim(", every project") : ""}`);
  print(`${paint.dim("Open")} ${paint.bold(paint.cyan(String(server.url)))}`);
}

export function createViewCommand(): Command {
  return new Command("view")
    .description(
      `Start a local web page for browsing the executions and container runs in the run data store. Runs until stopped. Set ${VIEW_ALL_PROJECTS_ENV}=1 to show every project in the store, with a selector.`,
    )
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
        // The command's composition root: the only place the viewer reads the environment for it.
        await view(process.cwd(), options.port, options.dataDir, options.supabase, options.dev, viewsAllProjects(Bun.env));
      }),
    );
}
