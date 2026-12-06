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

// `thunderjar db migrate`, and its alias `db setup`: see src/features/db/db.ts.
import type { Services } from "../../services.ts";
import { Command } from "commander";
import { migrate } from "../../../features/db/db.ts";
import { reportingConfigErrors } from "../../configErrors.ts";

function createDbMigrateCommand(services: Services): Command {
  return new Command("migrate")
    .alias("setup")
    .description(
      "Create the run data store's tables in Postgres, or bring them up to date, with the URL in its adminUrlEnv, by default THUNDERJAR_DB_URL_ADMIN. Safe to run again.",
    )
    .action(reportingConfigErrors(services, async () => services.io.setExitCode(await migrate(services))));
}

export function createDbCommand(services: Services): Command {
  return new Command("db").description("Set up and migrate the run data store.").addCommand(createDbMigrateCommand(services));
}
