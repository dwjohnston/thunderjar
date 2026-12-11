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

// Scores container runs and records the scores, for `run` and `remeasure`: never throws, as the
// runs are recorded already, and `thunderjar rescore` can score them again.
import type { Measurement } from "./config/measurements.ts";
import { moduleLogger } from "../log/logger.ts";
import type { ContainerRunRecord, RunDataStore } from "../services/RunDataStore/RunDataStore.ts";
import type { ScoringInstruments } from "./scoreOf.ts";
import { scoreRuns } from "./scoreRuns.ts";

const log = moduleLogger("recordScores");

export type ScoreAndRecordInput = {
  task: string;
  description?: string;
  measurements: Measurement[];
  runs: ContainerRunRecord[];
  /** ISO timestamp. */
  scoredAt: string;
};

/** Scores `runs` by `measurements`, and records the scores in `store`. Logs a warning, never throws. */
export async function scoreAndRecord(store: Pick<RunDataStore, "recordScores">, instruments: ScoringInstruments, input: ScoreAndRecordInput): Promise<void> {
  try {
    const { scoring, unscored } = scoreRuns(instruments, input);
    if (unscored.length > 0) log.debug({ unscored: unscored.map(({ run, reason }) => ({ executionId: run.executionId, permutation: run.permutation, iteration: run.iteration, reason })) }, "runs not scored");
    if (scoring.runs.length > 0) await store.recordScores(scoring);
  } catch (error) {
    log.warn({ task: input.task, err: error }, "couldn't record the runs' scores");
  }
}
