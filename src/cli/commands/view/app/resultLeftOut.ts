// What the viewer is given of a turn's result file.
import type { ContainerRunRecord } from "../../../../services/RunDataStore/RunDataStore.ts";

/**
 * A result file's text as the viewer is given it: only whether there's one. A result file can be a
 * harness's whole event stream, hundreds of KB a turn, and the viewer only shows how the agent
 * ended. Its text is read only for a run that didn't end cleanly, for its failure hint.
 */
export const RESULT_LEFT_OUT = "";

const leftOut = (text: string | null) => (text === null ? null : RESULT_LEFT_OUT);

/** `run` with each of its result files as RESULT_LEFT_OUT, or null where there's none. */
export const withoutResultText = (run: ContainerRunRecord): ContainerRunRecord => ({
  ...run,
  harnessResult: leftOut(run.harnessResult),
  ...(run.turns !== undefined && { turns: run.turns.map((turn) => ({ ...turn, harnessResult: leftOut(turn.harnessResult) })) }),
});
