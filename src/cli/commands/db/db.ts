/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Model: claude-opus-5-5
 * Supervising engineer: David Johnston
 *
 *
 * Humans: add your notes here
 *
 *
 */

// `thunderjar db migrate` (alias `db setup`): creates a postgresStore's schema and brings its tables
// up to date, with the URL in its `adminUrlEnv`, so the URL every other command uses needs only to
// select, insert and update. A sqliteStore creates its own tables, so there's nothing to migrate.
import type { Services } from "../../services.ts";
import { Command } from "commander";
import { ConfigError } from "../../../domain/config/problems.ts";
import { findThunderjarRoot } from "../../../domain/config/projectFiles.ts";
import { loadProjectConfig } from "../../../domain/config/projectConfig.ts";
import { type MigrateResult, migratePostgres } from "../../../services/RunDataStore/migrations.ts";
import { reportingConfigErrors } from "../../configErrors.ts";

function createDbMigrateCommand(services: Services): Command {
  return new Command("migrate")
    .alias("setup")
    .description(
      "Create the run data store's tables in Postgres, or bring them up to date, with the URL in its adminUrlEnv, by default THUNDERJAR_DB_URL_ADMIN. Safe to run again.",
    )
    .action(
      reportingConfigErrors(services, async () => {
        const { runDataStore } = await loadProjectConfig(services, await findThunderjarRoot(services, services.env.cwd));
        if (runDataStore.kind !== "postgres") {
          services.displayer.print("The run data store is a SQLite file, which creates its own tables: there's nothing to migrate.");
          return;
        }
        const url = Bun.env[runDataStore.adminUrlEnv];
        if (!url) {
          throw new ConfigError(
            `db migrate updates the run data store's tables with the URL in ${runDataStore.adminUrlEnv}, which is not set.\nExport it with a URL that may create a schema and tables, e.g. the database owner's.`,
          );
        }
        const where = `the ${runDataStore.schema} schema of Postgres at $${runDataStore.adminUrlEnv}`;
        let result: MigrateResult;
        try {
          result = await migratePostgres(url, runDataStore.schema);
        } catch (error) {
          // The driver's message, never the URL, which holds a password.
          const message = (error instanceof Error ? error.message : String(error)).replaceAll(url, `$${runDataStore.adminUrlEnv}`);
          throw new ConfigError(`Couldn't migrate the run data store's tables in ${where}: ${message.split("\n")[0]}`);
        }
        for (const migration of result.applied) services.displayer.print(`Applied ${migration.id}: ${migration.name}`);
        services.displayer.print(
          result.applied.length === 0
            ? `✅ The run data store's tables in ${where} are up to date, at version ${result.version}.`
            : `✅ The run data store's tables in ${where} are at version ${result.version}.`,
        );
      }),
    );
}

export function createDbCommand(services: Services): Command {
  return new Command("db").description("Set up and migrate the run data store.").addCommand(createDbMigrateCommand(services));
}
