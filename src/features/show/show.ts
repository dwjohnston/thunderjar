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

// `thunderjar show <execution> [container run]`: the recorded results of an execution, or one
// container run's record. Metrics are the store's: the values runs were scored with, under the
// metrics hash of the group shown, the newest by default. A run outside that group is outdated: its
// metrics are blank.
import { containerRunId } from "../../domain/containerRunId.ts";
import { runName, runStanding, type StoredScores, summariseExecution } from "../../domain/executionSummary.ts";
import { storedScoresOf } from "../../domain/viewData.ts";
import type { ContainerRunRecord, ExecutionRecord } from "../../services/RunDataStore/RunDataStore.ts";
import { RunDataStoreError } from "../../services/RunDataStore/RunDataStore.ts";
import type { Services } from "../../services/Services.ts";
import { displayPath } from "../../utils/paths.ts";
import { renderContainerRun, renderExecution, type RunMetrics } from "./render.ts";

export type ShowOptions = {
  /** Print JSON: an execution's summary, or a container run's record. */
  json?: boolean;
  /** Show the group of the task's runs scored under this metrics hash, or a prefix of it, rather than the newest. */
  metricsHash?: string;
};

/**
 * Shows execution `executionId`, or its container run `containerRun`, by its name, e.g. `1-1`, or
 * its postrun image, from the run data store. Its metrics are the store's, of the group
 * `metricsHash` names, or the newest. Returns the exit code: 1 if there's nothing to show, or the
 * store can't be read.
 */
export async function show(
  executionId: string,
  containerRun: string | undefined,
  { json = false, metricsHash }: ShowOptions,
  deps: Pick<Services, "runDataStore" | "displayer" | "env">,
): Promise<number> {
  const { runDataStore: store, displayer } = deps;
  const fail = (message: string) => {
    displayer.printError(message);
    return 1;
  };
  let execution: ExecutionRecord | undefined;
  let runs: ContainerRunRecord[];
  let stored: StoredScores;
  try {
    execution = await store.getExecution(executionId);
    if (!execution) return fail(`No execution ${executionId} recorded. List them with \`thunderjar executions\`.`);
    runs = await store.containerRunsOf(executionId);
    stored = await storedScoresOf(store, execution, metricsHash);
  } catch (error) {
    if (!(error instanceof RunDataStoreError)) throw error;
    return fail(`Can't read ${displayPath(deps.env.cwd, error.path)}: ${error.message}`);
  }
  if (metricsHash !== undefined && !stored.comparison.groups.some((g) => g.metricsHash.startsWith(metricsHash))) {
    return fail(`Task ${execution.task} has no runs scored under metrics hash ${metricsHash}.`);
  }

  if (containerRun === undefined) {
    if (json) displayer.printJson(summariseExecution(execution, runs, stored));
    else displayer.print(renderExecution(execution, runs, stored, displayer.paint()));
    return 0;
  }
  const record = runs.find((run) => runName(run) === containerRun || run.postrunImage === containerRun);
  if (!record) return fail(`Execution ${executionId} has no container run ${containerRun}.`);
  if (json) {
    displayer.printJson(record);
    return 0;
  }
  const scores = stored.scores.find((s) => s.containerRunId === containerRunId(record));
  const metrics: RunMetrics = { metrics: stored.comparison.metrics, standing: runStanding(record, scores, stored.comparison), ...(scores === undefined ? {} : { scores }) };
  displayer.print(renderContainerRun(record, displayer.paint(), metrics));
  return 0;
}
