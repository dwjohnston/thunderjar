// Saves an execution's summary to the store, as `view` would show it now, for a page that can't
// summarise it itself: one with no project code to score its measures, e.g. one reading Supabase.
import { runTotals } from "../cli/format.ts";
import type { Measurement } from "../config/measurements.ts";
import { moduleLogger } from "../log/logger.ts";
import type { ExecutionRecord, RunDataStore } from "../services/RunDataStore/RunDataStore.ts";
import { summariseExecution } from "./executionSummary.ts";

const log = moduleLogger("saveSummary");

/**
 * Summarises `execution` from its container runs in `store`, with `measurements`, and saves it.
 * Never throws: the summary is a copy, so failing to save it only logs a warning.
 */
export async function saveSummary(store: Pick<RunDataStore, "containerRunsOf" | "recordSummary">, execution: ExecutionRecord, measurements: Measurement[]): Promise<void> {
  try {
    const runs = await store.containerRunsOf(execution.executionId);
    await store.recordSummary(execution.executionId, { summary: summariseExecution(execution, runs, measurements), totals: runTotals(runs) });
  } catch (error) {
    log.warn({ executionId: execution.executionId, err: error }, "couldn't save the execution's summary");
  }
}
