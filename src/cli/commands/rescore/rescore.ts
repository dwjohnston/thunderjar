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

// `thunderjar rescore <task>`: scores the stored measures of every recorded run of a task by its
// metrics as they are on disk now, and records the scores under their hashes, with no container.
// For a metric changed alone, e.g. mean to median. A run whose measures aren't of the task's
// measurements as they are now needs `remeasure`, and is left as it was. Nothing rescores on its own.
import { instruments } from "../../../instruments/instruments.ts";
import type { Services } from "../../services.ts";
import { Command } from "commander";
import { findThunderjarRoot } from "../../../domain/config/projectFiles.ts";
import { loadMeasurements } from "../../../domain/config/measurements.ts";
import { loadTaskDescription } from "../../../domain/config/taskDescription.ts";
import { runName } from "../../../domain/executionSummary.ts";
import { scoreRuns } from "../../../domain/scoreRuns.ts";
import { reportingConfigErrors } from "../../configErrors.ts";
import { dataDirOption } from "../../dataDir.ts";
import { plural } from "../../../utils/format.ts";
import { jsonOption } from "../../json.ts";

/** The services a helper writes its output and exit code with. */
type Out = Pick<Services, "displayer" | "io" | "fs" | "moduleLoader" | "runDataStore" | "runDataStoreLocation">;

type Options = { dataDir?: string; json?: boolean };

/** Why runs weren't rescored: the reason, if they share one, else how many each. */
function reasons(runs: { reason: string }[]): string {
  const counts = Map.groupBy(runs, ({ reason }) => reason);
  if (counts.size === 1) return [...counts.keys()][0]!;
  return [...counts].map(([reason, of]) => `${of.length} ${reason}`).join(", ");
}

async function rescore(services: Out, cwd: string, task: string, { json = false }: Options): Promise<void> {
  const root = await findThunderjarRoot(services, cwd);
  const { runDataStore: store } = services;
  const executions = (await store.listExecutions()).filter((execution) => execution.task === task).toReversed();
  if (executions.length === 0) {
    services.displayer.printError(`No executions of task ${task} recorded. List the executions with \`thunderjar executions\`.`);
    services.io.setExitCode(1);
    return;
  }
  const measurements = await loadMeasurements(services, instruments, root, task);
  const description = await loadTaskDescription(services, root, task);
  const runs = [];
  for (const execution of executions) runs.push(...(await store.containerRunsOf(execution.executionId)));

  const { scoring, unscored, metricsHash } = scoreRuns({
    task,
    ...(description === undefined ? {} : { description }),
    measurements,
    runs,
    scoredAt: new Date().toISOString(),
  });
  await store.recordScores(scoring);

  const rescored = runs.filter((run) => !unscored.some((u) => u.run === run)).map((run) => ({ executionId: run.executionId, run: runName(run) }));
  const notRescored = unscored.map(({ run, reason }) => ({ executionId: run.executionId, run: runName(run), reason }));
  const not = notRescored.length === 0 ? "" : `, not ${notRescored.length} (${reasons(notRescored)})`;
  services.displayer.print(`rescored ${plural(rescored.length, "run")}${not}`);
  if (notRescored.some(({ reason }) => reason !== "never measured")) services.displayer.print("Remeasure them with `thunderjar remeasure <test case | execution>`.");
  if (json) services.displayer.printJson({ metricsHash, rescored, notRescored });
}

export function createRescoreCommand(services: Services): Command {
  return new Command("rescore")
    .description(
      "Score the stored measures of every recorded run of a task by its metrics as they are on disk now, with no container, e.g. after changing a metric from mean to median. Runs whose measurements have changed since are left as they were: remeasure them.",
    )
    .argument("<task>", "the task whose runs to rescore")
    .addOption(dataDirOption())
    .addOption(jsonOption())
    .action(
      reportingConfigErrors(services, async (task: string, options: Options) => {
        await rescore(services, services.env.cwd, task, options);
      }),
    );
}
