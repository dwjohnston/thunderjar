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

// Turns Ctrl+C, or SIGTERM, into an abort signal. See
// project-md/human-safe-space/refactor-work/interrupts.md.
import type { Io, StopSignal } from "../Io/Io.ts";

/**
 * One signal, aborted once. Its `reason` is the StopSignal that aborted it, so a command can pick
 * its exit code: 130 for SIGINT, 143 for SIGTERM.
 */
export interface Interrupts {
  /** Ctrl+C, or SIGTERM: stop everything now. */
  readonly forceQuit: AbortSignal;
  /**
   * Starts listening for SIGINT and SIGTERM. Returns a function that stops.
   *
   * Not on from the start: a SIGINT listener replaces the default exit, so only a command that
   * cleans up as it quits listens, and only while it runs.
   */
  listen(): () => void;
  /** The exit code for a command it interrupted: 143 if SIGTERM stopped it, otherwise 130. */
  exitCode(): number;
}

/** What a signal does: aborts `forceQuit`, keeping the first signal's reason. Shared by the real one and the fake. */
export class InterruptSwitch {
  private readonly forceQuitController = new AbortController();
  readonly forceQuit = this.forceQuitController.signal;

  receive(signal: StopSignal): void {
    // Aborting one already aborted does nothing, so it keeps its first reason.
    this.forceQuitController.abort(signal);
  }
}

/** Interrupts from `io`'s stop signals. */
export function createInterrupts(io: Pick<Io, "onStop">): Interrupts {
  const signals = new InterruptSwitch();
  return {
    forceQuit: signals.forceQuit,
    listen: () => io.onStop((signal) => signals.receive(signal)),
    exitCode: () => interruptedExitCode(signals),
  };
}

/** The exit code for an interrupted command: 143 if SIGTERM stopped it, otherwise 130. */
export function interruptedExitCode({ forceQuit }: Pick<Interrupts, "forceQuit">): number {
  return forceQuit.reason === "SIGTERM" ? 143 : 130;
}
