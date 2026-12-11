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

// Picks the run data store a command uses, and builds it: a SQLite file in `--data-dir`, or else
// what the project's config names. Called by src/main.ts, which loads the config.
import { resolvePath } from "../../utils/paths.ts";
import type { Clock } from "../Clock/Clock.ts";
import type { Env } from "../Env/Env.ts";
import type { Fs } from "../Fs/Fs.ts";
import { postgresStore, type RunDataStore, sqliteStore, storeFileIn, type TotalsOf } from "./RunDataStore.ts";

/** A project config's `runDataStore`, checked, with its defaults filled in. */
export type RunDataStoreConfig = { kind: "sqlite"; path: string } | { kind: "postgres"; urlEnv: string; schema: string; adminUrlEnv: string };

/** An open run data store, and where it is: an absolute file path, or a description of a database. */
export type OpenedRunDataStore = { store: RunDataStore; where: string };

/** The config names a Postgres store whose URL is in the variable `urlEnv`, which is unset or empty. */
export class RunDataStoreUrlUnsetError extends Error {
  readonly urlEnv: string;

  constructor(urlEnv: string) {
    super(`The run data store is Postgres, at the URL in ${urlEnv}, which is not set.\nExport it in the shell that runs thunderjar, or pass --data-dir to use a local SQLite file.`);
    this.urlEnv = urlEnv;
  }
}

export type RunDataStoreSource = {
  /** The value of `--data-dir`, if given: the store is `runs.sqlite` in it, whatever the config says. */
  dataDir?: string;
  /**
   * The folder holding the project's `.thunderjar/` folder, which a SQLite path is resolved
   * against, and its config's `runDataStore`. Called only without `dataDir`, so `--data-dir` works
   * outside a project.
   */
  project: () => Promise<{ projectDir: string; runDataStore: RunDataStoreConfig }>;
  /** Adds up the container runs of an execution with no saved summary. */
  totalsOf: TotalsOf;
  /** Told the path of an old SQLite store's file once it has been deleted. */
  onDeleted?: (path: string) => void;
};

/**
 * The run data store: the SQLite file `runs.sqlite` in `dataDir`, resolved against `env.cwd`, or
 * else the project's `runDataStore`: a SQLite path resolved against the project's folder, or a
 * Postgres database whose URL is in the variable it names. Nothing is read or connected to until
 * the store is used. Throws a RunDataStoreUrlUnsetError if that variable is unset, and whatever `project` throws.
 */
export async function openRunDataStore(
  { env, fs, clock }: { env: Env; fs: Fs; clock: Clock },
  { dataDir, project, totalsOf, onDeleted }: RunDataStoreSource,
): Promise<OpenedRunDataStore> {
  const sqliteAt = (where: string) => ({ store: sqliteStore({ fs }, where, { totalsOf, onDeleted }), where });
  if (dataDir !== undefined) return sqliteAt(storeFileIn(resolvePath(env.cwd, dataDir)));
  const { projectDir, runDataStore } = await project();
  if (runDataStore.kind === "sqlite") return sqliteAt(resolvePath(projectDir, runDataStore.path));
  const url = env.variables[runDataStore.urlEnv];
  if (!url) throw new RunDataStoreUrlUnsetError(runDataStore.urlEnv);
  const where = `Postgres at $${runDataStore.urlEnv}`;
  return { store: postgresStore({ clock }, url, where, { totalsOf, schema: runDataStore.schema, adminUrlEnv: runDataStore.adminUrlEnv }), where };
}
