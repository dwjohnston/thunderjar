import { Option } from "commander";
import { ConfigError, FOLDER, findThunderjarRoot } from "../config/loader.ts";
import { loadProjectConfig } from "../config/projectConfig.ts";
import { print } from "./output.ts";
import { postgresStore, type RunDataStore, sqliteStore, storeFileIn } from "../store/runDataStore.ts";

/** `--data-dir <dir>`: the folder holding the run data store, `runs.sqlite`, instead of the config's `runDataStore`. */
export function dataDirOption(): Option {
  return new Option("--data-dir <dir>", `the folder holding the run data store, as runs.sqlite, instead of the runDataStore of ${FOLDER}/thunderjar.config.ts`);
}

/** `path` resolved against `cwd`, without `.` or `..` segments or a trailing slash. */
export function resolvePath(cwd: string, path: string): string {
  const segments: string[] = [];
  for (const segment of (path.startsWith("/") ? path : `${cwd}/${path}`).split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") segments.pop();
    else segments.push(segment);
  }
  return `/${segments.join("/")}`;
}

/** An open run data store, and where it is: an absolute file path, or a description of a database. */
/** The store, where it is, as messages name it, and the project whose runs it reads, if it has one. */
export type OpenStore = { store: RunDataStore; where: string; project?: string };

/** A SQLite store at `path`, of `project`'s runs, that says, in one line, when it deletes an old store's file. */
const sqliteAt = (path: string, project: string | undefined) =>
  sqliteStore(path, {
    project,
    onDeleted: (deleted) => print(`Deleted the run data store at ${deleted}: it was written by an older thunderjar, in a format this one doesn't read.`),
  });

/** The project of the `.thunderjar/` folder in `cwd` or above it, or undefined if there's none. */
async function projectAbove(cwd: string): Promise<string | undefined> {
  let root: string;
  try {
    root = await findThunderjarRoot(cwd);
  } catch (error) {
    if (error instanceof ConfigError) return undefined;
    throw error;
  }
  return (await loadProjectConfig(root)).project;
}

/**
 * The run data store, of the config's `project`'s runs: the SQLite file `runs.sqlite` in `dataDir`,
 * resolved against `cwd`, or else the config's `runDataStore`: a SQLite path resolved against the
 * project folder holding `root`, the `.thunderjar/` folder, or a Postgres database whose URL is in
 * the variable it names. `root` is found from `cwd` if not given. With `dataDir` and no
 * `.thunderjar/` folder, the store reads every project's runs, and can't write. Throws a
 * ConfigError if that variable is unset.
 */
export async function openStore(
  cwd: string,
  dataDir?: string,
  root?: string,
  env: Record<string, string | undefined> = Bun.env,
): Promise<OpenStore> {
  if (dataDir !== undefined) {
    const where = storeFileIn(resolvePath(cwd, dataDir));
    const project = root === undefined ? await projectAbove(cwd) : (await loadProjectConfig(root)).project;
    return { store: sqliteAt(where, project), where, ...(project !== undefined && { project }) };
  }
  const thunderjarRoot = root ?? (await findThunderjarRoot(cwd));
  const { project, runDataStore } = await loadProjectConfig(thunderjarRoot);
  if (runDataStore.kind === "postgres") {
    const url = env[runDataStore.urlEnv];
    if (!url) {
      throw new ConfigError(
        `The run data store is Postgres, at the URL in ${runDataStore.urlEnv}, which is not set.\nExport it in the shell that runs thunderjar, or pass --data-dir to use a local SQLite file.`,
      );
    }
    const where = `Postgres at $${runDataStore.urlEnv}`;
    return { store: postgresStore(url, where, { project, schema: runDataStore.schema, adminUrlEnv: runDataStore.adminUrlEnv }), where, project };
  }
  const where = resolvePath(resolvePath(thunderjarRoot, ".."), runDataStore.path);
  return { store: sqliteAt(where, project), where, ...(project !== undefined && { project }) };
}

/** `path`, an absolute path, relative to `cwd` if it's inside it. */
export function displayPath(cwd: string, path: string): string {
  const base = resolvePath(cwd, ".");
  return path.startsWith(`${base}/`) ? path.slice(base.length + 1) : path;
}

/**
 * The value of `--data-dir` in `args`, the command line after `bun index.ts`, as `--data-dir <dir>`
 * or `--data-dir=<dir>`, or undefined. Read before Commander parses the command line, so the
 * composition root can build the run data store; the last one wins, as Commander's does.
 */
export function dataDirFromArgs(args: readonly string[]): string | undefined {
  let dataDir: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "--") break;
    if (arg === "--data-dir" && i + 1 < args.length) dataDir = args[++i];
    else if (arg.startsWith("--data-dir=")) dataDir = arg.slice("--data-dir=".length);
  }
  return dataDir;
}
