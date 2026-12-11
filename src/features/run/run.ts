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

// `thunderjar run`: what the command hands its parsed options to. Runs level 1, says what went
// wrong if it stopped on an error it knows, and returns the exit code.
import { ConfigError } from "../../domain/config/problems.ts";
import type { Services } from "../../services/Services.ts";
import { runCommand } from "./runCommand/runCommand.ts";
import { describeFailure } from "./runFailure/runFailure.ts";
import type { Dependencies, Manifest, RunOptions } from "./types.ts";

export { isConcurrency } from "../../domain/config/projectConfig.ts";
export { FOLDER } from "../../domain/config/projectLayout.ts";
export type { RunOptions };

/** The services `run` uses, of those src/main.ts built. */
export type RunServices = Pick<
  Services<Manifest>,
  | "env"
  | "runSettings"
  | "clock"
  | "random"
  | "fs"
  | "moduleLoader"
  | "process"
  | "hostDocker"
  | "runtimeDocker"
  | "runDataStore"
  | "runDataStoreLocation"
  | "state"
  | "displayer"
  | "tracer"
  | "io"
  | "interrupts"
>;

/** `services`, by the names the levels below know them by. */
export function dependencies(services: RunServices): Dependencies {
  const { io, runSettings, runDataStore, runDataStoreLocation, ...rest } = services;
  return { ...rest, settings: runSettings, runStore: runDataStore, runStoreLocation: runDataStoreLocation, stdout: io.stdout, stderr: io.stderr };
}

/**
 * Runs test case `testCaseName` as `options` say, and returns the exit code: 0, or 1 if a container
 * run didn't complete or the execution failed, or 130 or 143 if it was interrupted.
 *
 * An error it knows is printed, each line as an error: a problem with the project's configuration,
 * Docker or the run data store failing, a runtime hook failing. Any other is a bug, and is thrown.
 */
export async function run(testCaseName: string, options: RunOptions, services: RunServices): Promise<number> {
  const { displayer, state } = services;
  try {
    const { exitCode, error } = await runCommand(testCaseName, options, dependencies(services));
    if (error !== undefined) displayer.printError(error);
    return exitCode;
  } catch (caught) {
    if (caught instanceof ConfigError) {
      for (const problem of caught.problems) displayer.printError(problem);
      return 1;
    }
    const failure = describeFailure(caught, services.env.cwd, state.get().run.execution !== undefined);
    if (failure === undefined) throw caught;
    displayer.printError(failure);
    // Its afterExecution ran as it stopped: if that failed too, level 2 left why in the notes.
    for (const note of state.get().run.notes ?? []) if (note.startsWith("The runtime's afterExecution failed")) displayer.printError(note);
    return 1;
  }
}
