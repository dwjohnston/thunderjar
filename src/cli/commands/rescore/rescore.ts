/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Model: claude-opus-5-5
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

// `thunderjar rescore <task>`: the commander definition. The work is in src/features/rescore.
// Nothing rescores on its own.
import { Command } from "commander";
import { rescore, type RescoreOptions } from "../../../features/rescore/rescore.ts";
import { reportingConfigErrors } from "../../configErrors.ts";
import { dataDirOption } from "../../dataDir.ts";
import { jsonOption } from "../../json.ts";
import type { Services } from "../../services.ts";

type Options = RescoreOptions & { dataDir?: string };

export function createRescoreCommand(services: Services): Command {
  return new Command("rescore")
    .description(
      "Score the stored measures of every recorded run of a task by its metrics as they are on disk now, with no container, e.g. after changing a metric from mean to median. Runs whose measurements have changed since are left as they were: remeasure them.",
    )
    .argument("<task>", "the task whose runs to rescore")
    .addOption(dataDirOption())
    .addOption(jsonOption())
    .action(
      reportingConfigErrors(services, async (task: string, { json }: Options) => {
        services.io.setExitCode(await rescore(task, json === undefined ? {} : { json }, services));
      }),
    );
}
