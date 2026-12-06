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
/* oxlint-disable thunderjar/no-ambient-nondeterminism -- allowlisted until it takes its services: see scripts/oxlint/README.md */

// `thunderjar rescore <task>`: scores the stored measures of every recorded run of a task by its
// metrics as they are on disk now, and records the scores under their hashes, with no container.
// For a metric changed alone, e.g. mean to median. A run whose measures aren't of the task's
// measurements as they are now needs `remeasure`, and is left as it was. Nothing rescores on its own.
import { Command } from "commander";
import { findThunderjarRoot } from "../../../config/loader.ts";
import { loadMeasurements } from "../../../config/measurements.ts";
import { loadTaskDescription } from "../../../config/taskDescription.ts";
import { runName } from "../../../execution/executionSummary.ts";
import { scoreRuns } from "../../../execution/scoreRuns.ts";
import { reportingConfigErrors } from "../../configErrors.ts";
import { dataDirOption, openStore } from "../../dataDir.ts";
import { plural } from "../../format.ts";
import { jsonOption } from "../../json.ts";
import { print, printError, printJson } from "../../output.ts";

type Options = { dataDir?: string; json?: boolean };

/** Why runs weren't rescored: the reason, if they share one, else how many each. */
function reasons(runs: { reason: string }[]): string {
  const counts = Map.groupBy(runs, ({ reason }) => reason);
  if (counts.size === 1) return [...counts.keys()][0]!;
  return [...counts].map(([reason, of]) => `${of.length} ${reason}`).join(", ");
}

async function rescore(cwd: string, task: string, { dataDir, json = false }: Options): Promise<void> {
  const root = await findThunderjarRoot(cwd);
  const { store } = await openStore(cwd, dataDir, root);
  const executions = (await store.listExecutions()).filter((execution) => execution.task === task).toReversed();
  if (executions.length === 0) {
    printError(`No executions of task ${task} recorded. List the executions with \`thunderjar executions\`.`);
    process.exitCode = 1;
    return;
  }
  const measurements = await loadMeasurements(root, task);
  const description = await loadTaskDescription(root, task);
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
  print(`rescored ${plural(rescored.length, "run")}${not}`);
  if (notRescored.some(({ reason }) => reason !== "never measured")) print("Remeasure them with `thunderjar remeasure <test case | execution>`.");
  if (json) printJson({ metricsHash, rescored, notRescored });
}

export function createRescoreCommand(): Command {
  return new Command("rescore")
    .description(
      "Score the stored measures of every recorded run of a task by its metrics as they are on disk now, with no container, e.g. after changing a metric from mean to median. Runs whose measurements have changed since are left as they were: remeasure them.",
    )
    .argument("<task>", "the task whose runs to rescore")
    .addOption(dataDirOption())
    .addOption(jsonOption())
    .action(
      reportingConfigErrors(async (task: string, options: Options) => {
        await rescore(process.cwd(), task, options);
      }),
    );
}
