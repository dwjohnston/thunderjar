// Saves an execution's summary to the store, as `view` would show it now, with its runs' totals,
// which the viewer's list reads. The summary is built from the store's scores, so it needs no
// project code.
import { runTotals } from "../utils/format.ts";
import { moduleLogger } from "../log/logger.ts";
import type { ExecutionRecord, RunDataStore } from "../services/RunDataStore/RunDataStore.ts";
import { type ExecutionSummary, summariseExecution } from "./executionSummary.ts";

const log = moduleLogger("saveSummary");

type Reads = Pick<RunDataStore, "containerRunsOf" | "scoresOf" | "comparisonOf">;

/** `execution` summarised from `store`, showing the group of runs `metricsHash` names, or else the newest. */
export async function storedSummary(store: Reads, execution: ExecutionRecord, metricsHash?: string): Promise<{ summary: ExecutionSummary; runs: Awaited<ReturnType<RunDataStore["containerRunsOf"]>> }> {
  const [runs, scores, comparison] = await Promise.all([
    store.containerRunsOf(execution.executionId),
    store.scoresOf(execution.executionId),
    store.comparisonOf(execution.task, metricsHash),
  ]);
  return { summary: summariseExecution(execution, runs, { comparison, scores }), runs };
}

/**
 * Summarises `execution` from `store`, and saves it. Never throws: the summary is a copy, so
 * failing to save it only logs a warning.
 */
export async function saveSummary(store: Reads & Pick<RunDataStore, "recordSummary">, execution: ExecutionRecord): Promise<void> {
  try {
    const { summary, runs } = await storedSummary(store, execution);
    await store.recordSummary(execution.executionId, { summary, totals: runTotals(runs) });
  } catch (error) {
    log.warn({ executionId: execution.executionId, err: error }, "couldn't save the execution's summary");
  }
}
