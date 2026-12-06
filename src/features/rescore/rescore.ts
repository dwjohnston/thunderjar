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

// Rescoring a task: scores the stored measures of every recorded run of it by its metrics as they
// are on disk now, and records the scores under their hashes, with no container. For a metric
// changed alone, e.g. mean to median. A run whose measures aren't of the task's measurements as
// they are now needs a remeasure, and is left as it was.
import { loadMeasurements } from "../../domain/config/measurements.ts";
import { findThunderjarRoot } from "../../domain/config/projectFiles.ts";
import { loadTaskDescription } from "../../domain/config/taskDescription.ts";
import { runName } from "../../domain/executionSummary.ts";
import { scoreRuns } from "../../domain/scoreRuns.ts";
import { instruments } from "../../instruments/instruments.ts";
import type { Services } from "../../services/Services.ts";
import { plural } from "../../utils/format.ts";

export type RescoreOptions = {
  /** Also print the metrics hash and each run rescored or not, as JSON. */
  json?: boolean;
};

/** Why runs weren't rescored: the reason, if they share one, else how many each. */
function reasons(runs: { reason: string }[]): string {
  const counts = Map.groupBy(runs, ({ reason }) => reason);
  if (counts.size === 1) return [...counts.keys()][0]!;
  return [...counts].map(([reason, of]) => `${of.length} ${reason}`).join(", ");
}

/**
 * Rescores every recorded run of `task`, in the project `deps.env.cwd` is in. Prints how many it
 * rescored, and how many it couldn't and why, and returns the exit code: 1 if no execution of
 * `task` is recorded. Throws a ConfigError if the task's measurements are wrong.
 */
export async function rescore(
  task: string,
  { json = false }: RescoreOptions,
  deps: Pick<Services, "fs" | "moduleLoader" | "env" | "runDataStore" | "displayer" | "clock">,
): Promise<number> {
  const { runDataStore: store, displayer } = deps;
  const root = await findThunderjarRoot(deps, deps.env.cwd);
  const executions = (await store.listExecutions()).filter((execution) => execution.task === task).toReversed();
  if (executions.length === 0) {
    displayer.printError(`No executions of task ${task} recorded. List the executions with \`thunderjar executions\`.`);
    return 1;
  }
  const measurements = await loadMeasurements(deps, instruments, root, task);
  const description = await loadTaskDescription(deps, root, task);
  const runs = [];
  for (const execution of executions) runs.push(...(await store.containerRunsOf(execution.executionId)));

  const { scoring, unscored, metricsHash } = scoreRuns(instruments, {
    task,
    ...(description === undefined ? {} : { description }),
    measurements,
    runs,
    scoredAt: new Date(deps.clock.now()).toISOString(),
  });
  await store.recordScores(scoring);

  const rescored = runs.filter((run) => !unscored.some((u) => u.run === run)).map((run) => ({ executionId: run.executionId, run: runName(run) }));
  const notRescored = unscored.map(({ run, reason }) => ({ executionId: run.executionId, run: runName(run), reason }));
  const not = notRescored.length === 0 ? "" : `, not ${notRescored.length} (${reasons(notRescored)})`;
  displayer.print(`rescored ${plural(rescored.length, "run")}${not}`);
  if (notRescored.some(({ reason }) => reason !== "never measured")) displayer.print("Remeasure them with `thunderjar remeasure <test case | execution>`.");
  if (json) displayer.printJson({ metricsHash, rescored, notRescored });
  return 0;
}
