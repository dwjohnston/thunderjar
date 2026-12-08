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
//
// It migrates the whole schema, every project's runs in it, and needs no other project's config.
// `--rename-project default=widgets` then gives runs recorded before projects to a project.
import { Command } from "commander";
import { ConfigError, findThunderjarRoot } from "../../../config/loader.ts";
import { loadProjectConfig } from "../../../config/projectConfig.ts";
import { DEFAULT_PROJECT, type MigrateResult, migratePostgres } from "../../../services/RunDataStore/migrations.ts";
import { renamePostgresProject } from "../../../services/RunDataStore/relational/relationalStore.ts";
import { reportingConfigErrors } from "../../configErrors.ts";
import { print } from "../../output.ts";

/** `from=to`, as `--rename-project` takes it, split. */
function parseRename(value: string): { from: string; to: string } {
  const [from, to, ...rest] = value.split("=");
  if (!from || !to || rest.length > 0) throw new ConfigError(`--rename-project takes <from>=<to>, e.g. ${DEFAULT_PROJECT}=widgets, got ${JSON.stringify(value)}.`);
  return { from, to };
}

function createDbMigrateCommand(): Command {
  return new Command("migrate")
    .alias("setup")
    .description(
      "Create the run data store's tables in Postgres, or bring them up to date, with the URL in its adminUrlEnv, by default THUNDERJAR_DB_URL_ADMIN. Migrates every project's runs in the schema. Safe to run again.",
    )
    .option(
      "--rename-project <from=to>",
      `after migrating, give project <from>'s runs to <to>, e.g. ${DEFAULT_PROJECT}=widgets for the runs recorded before projects`,
    )
    .action(
      reportingConfigErrors(async (options: { renameProject?: string }) => {
        const rename = options.renameProject === undefined ? undefined : parseRename(options.renameProject);
        const { runDataStore } = await loadProjectConfig(await findThunderjarRoot(process.cwd()));
        if (runDataStore.kind !== "postgres") {
          print("The run data store is a SQLite file, which creates its own tables: there's nothing to migrate.");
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
        for (const migration of result.applied) print(`Applied ${migration.id}: ${migration.name}`);
        print(
          result.applied.length === 0
            ? `✅ The run data store's tables in ${where} are up to date, at version ${result.version}.`
            : `✅ The run data store's tables in ${where} are at version ${result.version}.`,
        );
        if (rename === undefined) return;
        let renamed: { executions: number };
        try {
          renamed = await renamePostgresProject(url, runDataStore.schema, rename.from, rename.to);
        } catch (error) {
          const message = (error instanceof Error ? error.message : String(error)).replaceAll(url, `$${runDataStore.adminUrlEnv}`);
          throw new ConfigError(`Couldn't rename project ${rename.from} to ${rename.to} in ${where}: ${message.split("\n")[0]}`);
        }
        const n = renamed.executions;
        print(`✅ Project ${rename.from}'s ${n} execution${n === 1 ? " is" : "s are"} now ${rename.to}'s.`);
      }),
    );
}

export function createDbCommand(): Command {
  return new Command("db").description("Set up and migrate the run data store.").addCommand(createDbMigrateCommand());
}
