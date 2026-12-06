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

// `thunderjar db migrate`: creates a postgresStore's schema and brings its tables up to date, with
// the URL in its `adminUrlEnv`, so the URL every other command uses needs only to select, insert
// and update. A sqliteStore creates its own tables, so there's nothing to migrate.
import { ConfigError } from "../../domain/config/problems.ts";
import { loadProjectConfig } from "../../domain/config/projectConfig.ts";
import { findThunderjarRoot } from "../../domain/config/projectFiles.ts";
import type { MigrationResult } from "../../services/RunDataStoreMigrator/RunDataStoreMigrator.ts";
import type { Services } from "../../services/Services.ts";

/**
 * Migrates the run data store of the nearest `.thunderjar/` folder, in the folder it's run in or
 * above it, and prints each migration it applied, then the version the tables are at. Returns the
 * exit code. Throws a ConfigError if the admin URL's variable isn't set, or the migration fails:
 * its message never holds the URL, which has a password in it.
 */
export async function migrate(deps: Pick<Services, "fs" | "moduleLoader" | "env" | "displayer" | "runDataStoreMigrator">): Promise<number> {
  const { displayer, env } = deps;
  const { runDataStore } = await loadProjectConfig(deps, await findThunderjarRoot(deps, env.cwd));
  if (runDataStore.kind !== "postgres") {
    displayer.print("The run data store is a SQLite file, which creates its own tables: there's nothing to migrate.");
    return 0;
  }
  const url = env.variables[runDataStore.adminUrlEnv];
  if (!url) {
    throw new ConfigError(
      `db migrate updates the run data store's tables with the URL in ${runDataStore.adminUrlEnv}, which is not set.\nExport it with a URL that may create a schema and tables, e.g. the database owner's.`,
    );
  }
  const where = `the ${runDataStore.schema} schema of Postgres at $${runDataStore.adminUrlEnv}`;
  let result: MigrationResult;
  try {
    result = await deps.runDataStoreMigrator.migratePostgres(url, runDataStore.schema);
  } catch (error) {
    const message = (error instanceof Error ? error.message : String(error)).replaceAll(url, `$${runDataStore.adminUrlEnv}`);
    throw new ConfigError(`Couldn't migrate the run data store's tables in ${where}: ${message.split("\n")[0]}`);
  }
  for (const migration of result.applied) displayer.print(`Applied ${migration.id}: ${migration.name}`);
  displayer.print(
    result.applied.length === 0
      ? `✅ The run data store's tables in ${where} are up to date, at version ${result.version}.`
      : `✅ The run data store's tables in ${where} are at version ${result.version}.`,
  );
  return 0;
}
