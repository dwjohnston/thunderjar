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

// Timing a phase of the execution into the run state, where `--timings` and `--json` show it.
import { addTiming, updateRun } from "../../../services/ApplicationState/ApplicationState.ts";
import type { Dependencies } from "../types.ts";

/** The phases, in the order they're shown. */
export const PHASES = ["build", "pushPrerun", "pullPrerun", "agent", "collect", "commit", "secretSearch", "pushPostrun", "measure"] as const;
export type Phase = (typeof PHASES)[number];

/**
 * Runs `job` as one run of `phase`, adding how long it took to the state, whether it returns or
 * throws. It's traced as a span named after the phase, under the span keyed `parent`.
 */
export async function timed<T>(deps: Pick<Dependencies, "state" | "clock" | "tracer">, phase: Phase, job: () => Promise<T>, parent?: string): Promise<T> {
  const startedAt = deps.clock.now();
  try {
    return await deps.tracer.span(phase, { parent }, job);
  } finally {
    const ms = deps.clock.now() - startedAt;
    deps.state.update(updateRun((run) => addTiming(run, phase, ms)));
  }
}
