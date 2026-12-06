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

// For tests of the real stores: temporary folders for SQLite files, outside the repo, and the
// stores built on the real filesystem and clock, with a plain `totalsOf`.
import { $ } from "bun";
import { createClockService } from "../Clock/Clock.ts";
import { createFsService } from "../Fs/Fs.ts";
import { postgresStore, type PostgresStoreOptions, type RunDataStore, sqliteStore, type SqliteStoreOptions, type TotalsOf } from "./RunDataStore.ts";

const SYSTEM_TMP_DIR = (Bun.env.TMPDIR ?? "/tmp").replace(/(.)\/+$/, "$1");

const made: string[] = [];

/** The path of a folder for a test's files, not yet made: a store makes its file's folder. `removeTempDirs` deletes it. */
export function tempDir(): string {
  const dir = `${SYSTEM_TMP_DIR}/thunderjar-run-data-store-tests/${crypto.randomUUID()}`;
  made.push(dir);
  return dir;
}

/** Deletes the folders `tempDir` made: call after each test. */
export async function removeTempDirs(): Promise<void> {
  for (const dir of made.splice(0)) await $`rm -rf ${dir}`.quiet();
}

/** How many runs there are, and the cost of those whose every model has one: enough to tell runs' totals from saved ones. */
export const runsAndCost: TotalsOf = (runs) => {
  const costs = runs.flatMap(({ tokenCosts }) =>
    tokenCosts?.outcome === "collected" && tokenCosts.models.every((model) => model.costUsd !== undefined) ? [tokenCosts.models.reduce((sum, model) => sum + (model.costUsd as number), 0)] : [],
  );
  return { runs: runs.length, withTokens: 0, withCost: costs.length, ...(costs.length === 0 ? {} : { costUsd: costs.reduce((a, b) => a + b, 0) }) };
};

/** The SQLite store at `path`, on the real filesystem, with `runsAndCost` unless `options` gives a `totalsOf`. */
export const testSqliteStore = (path: string, options: Partial<SqliteStoreOptions> = {}): RunDataStore =>
  sqliteStore({ fs: createFsService() }, path, { totalsOf: runsAndCost, ...options });

/** The Postgres store at `url`, on the real clock, with `runsAndCost` unless `options` gives a `totalsOf`. */
export const testPostgresStore = (url: string, label: string, options: Partial<PostgresStoreOptions> = {}): RunDataStore =>
  postgresStore({ clock: createClockService() }, url, label, { totalsOf: runsAndCost, ...options });
