/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Session Id: session_01LCLeLjTC1bzhycPs8knbmL
 * Supervising engineer: Claude
 *
 *
 * Humans: add your notes here
 *
 *
 */

// `thunderjar purge image`: deletes the images executions left, from the local Docker daemon and
// the image store, and marks each postrun image purged on its container run's record. It says
// what it would purge and asks first. `purge` is a group: `capture` (capture.ts) is its other command.
import { Command, Option } from "commander";
import { IMAGE_KINDS, PURGE_PLACES } from "../../../features/purge/purge.ts";
import { purgeImage, type PurgeImageOptions } from "../../../features/purge/purgeImage.ts";
import { reportingConfigErrors } from "../../configErrors.ts";
import { dataDirOption } from "../../dataDir.ts";
import { imagePrefixOption } from "../../imagePrefix.ts";
import { jsonOption } from "../../json.ts";
import type { Services } from "../../services.ts";
import { olderThanOption } from "./age.ts";
import { createPurgeCaptureCommand } from "./capture.ts";

export function createPurgeImageCommand(services: Services): Command {
  return new Command("image")
    .description(
      "Delete the images executions left, from the local Docker daemon and the image store, and mark each postrun image purged in the run data store: its run's measures stay. Says what it would purge, and asks first.",
    )
    .argument("[executions...]", "the IDs of the executions whose images to purge, as listed by `thunderjar executions`")
    .option("--test-case <name>", "the executions of test case <name>, or with --kind prerun, the prerun images it builds now")
    .addOption(olderThanOption("executions"))
    .option("--all", "every execution, or with --kind prerun, every prerun image")
    .addOption(new Option("--kind <kind>", "which images: the runs' postrun images, the prerun images they start from, or both").choices(IMAGE_KINDS).default("postrun"))
    .addOption(
      new Option("--from <place>", "where from: the local Docker daemon, the image store, or every place the config names").choices(PURGE_PLACES).default("all"),
    )
    .option("--reason <text>", "why, recorded with each postrun image purged")
    .option("--record-only", "delete nothing: only mark the postrun images purged, for images removed some other way")
    .option("-y, --yes", "don't ask first")
    .option("--dry-run", "only say what would be purged")
    .addOption(imagePrefixOption())
    .addOption(dataDirOption())
    .addOption(jsonOption())
    .action(
      reportingConfigErrors(services, async (executionIds: string[], options: PurgeImageOptions) => {
        services.io.setExitCode(await purgeImage(executionIds, options, services));
      }),
    );
}

export function createPurgeCommand(services: Services): Command {
  return new Command("purge").description("Delete what executions left behind, and record that it's gone.").addCommand(createPurgeImageCommand(services)).addCommand(createPurgeCaptureCommand(services));
}
