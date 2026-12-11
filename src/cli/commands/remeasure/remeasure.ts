/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Model: claude-opus-5-5
 * Session Id: session_01LCLeLiw2YB851n82Y1sd8t
 * Supervising engineer: David Johnston
 *
 *
 * Humans: add your notes here
 *
 *
 */

// `thunderjar remeasure <test case | execution>`: the commander definition. The work is in
// src/features/remeasure.
import { Command } from "commander";
import { remeasure, type RemeasureOptions } from "../../../features/remeasure/remeasure.ts";
import { reportingConfigErrors } from "../../configErrors.ts";
import { dataDirOption } from "../../dataDir.ts";
import { imagePrefixOption } from "../../imagePrefix.ts";
import { jsonOption } from "../../json.ts";
import type { Services } from "../../services.ts";

type Options = RemeasureOptions & { dataDir?: string };

export function createRemeasureCommand(services: Services): Command {
  return new Command("remeasure")
    .description(
      "Take a new pass of every one of the task's measurements, as they are on disk now, of past container runs, without running their agents again: each run is measured in a new measurement container from its postrun image, with its harness's collectors as they are now, and scored. Nothing is carried forward: the new pass is what `show` shows; earlier passes are kept beside it.",
    )
    .argument("<test case | execution>", "an execution's ID, as listed by `thunderjar executions`, or a test case's name, for every past execution of it")
    .addOption(dataDirOption())
    .addOption(imagePrefixOption())
    .addOption(jsonOption())
    .action(
      reportingConfigErrors(services, async (target: string, { imagePrefix, json }: Options) => {
        services.io.setExitCode(await remeasure(target, { imagePrefix, ...(json === undefined ? {} : { json }) }, services));
      }),
    );
}
