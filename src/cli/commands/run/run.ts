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

// `run`: its command line. src/features/run does the work.
import { Command, InvalidArgumentError, Option } from "commander";
import { FOLDER, isConcurrency, run, type RunOptions } from "../../../features/run/run.ts";
import { dataDirOption } from "../../dataDir.ts";
import { imagePrefixOption } from "../../imagePrefix.ts";
import { jsonOption } from "../../json.ts";
import { overridesOf, withOverrideOptions } from "../../overrides.ts";
import type { Services } from "../../services.ts";

type Options = RunOptions & { imagePrefix: string; dataDir?: string };

export function createRunCommand(services: Services): Command {
  return withOverrideOptions(new Command("run"))
    .description(
      "Run a test case: one execution, with a new ID. Builds any missing prerun image, then runs each iteration of each permutation in a container from its prerun image, commits it into its postrun image, takes the task's measurements of it, in a container from its postrun image, and records it in the run data store. With an image store in thunderjar.config.ts, checks your docker login for its registry first, and pushes each prerun and postrun image there. With a runtime in thunderjar.config.ts, builds the prerun images on it and runs the containers there, up to its concurrency at once, or THUNDERJAR_CONCURRENCY, or --concurrency. --iterations overrides the test case's iterations.",
    )
    .argument("<test case>", `the name of a test case, declared in ${FOLDER}/test-cases/<test case>.ts`)
    .option("--dry-run", "show the manifest: every permutation, run and image, without building or running anything")
    .option("--build-only", "build the missing prerun images, and push them to the image store if there's one, without running anything")
    .addOption(
      new Option("--concurrency <n>", "run up to <n> containers at once, instead of the runtime's concurrency, or one at a time").argParser((value: string) => {
        const n = Number(value);
        if (!/^\d+$/.test(value) || !isConcurrency(n)) throw new InvalidArgumentError("It must be a whole number, 1 or more.");
        return n;
      }),
    )
    .option("--timings", "once the execution ends, show how long each of its phases took: builds, pushes, pulls, agents, commits and measuring")
    .addOption(imagePrefixOption())
    .addOption(dataDirOption())
    .addOption(jsonOption())
    .action(async (name: string, options: Options) => {
      const exitCode = await run(
        name,
        {
          ...overridesOf(options),
          dryRun: options.dryRun,
          buildOnly: options.buildOnly,
          json: options.json,
          concurrency: options.concurrency,
          imagePrefix: options.imagePrefix,
          timings: options.timings,
        },
        services,
      );
      // Interrupted: its containers are gone, and whatever was waiting on them is left behind.
      if (exitCode >= 128) services.io.exit(exitCode);
      services.io.setExitCode(exitCode);
    });
}
