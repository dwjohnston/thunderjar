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

// `thunderjar executions [test case]`: the executions in the run data store, newest first.
import type { ExecutionRecord } from "../../services/RunDataStore/RunDataStore.ts";
import { RunDataStoreError } from "../../services/RunDataStore/RunDataStore.ts";
import type { Services } from "../../services/Services.ts";
import { displayPath } from "../../utils/paths.ts";
import { renderExecutions } from "./renderExecutions.ts";

export { FOLDER } from "../../domain/config/projectLayout.ts";

export type ExecutionsOptions = {
  /** List only this test case's executions. */
  testCase?: string;
  /** Print them as a JSON array of their records, `[]` if there are none. */
  json?: boolean;
};

/**
 * Lists the executions in the run data store, of test case `testCase` only if given, newest first.
 * Returns the exit code: 1 if the store can't be read.
 */
export async function executions({ testCase, json = false }: ExecutionsOptions, deps: Pick<Services, "runDataStore" | "displayer" | "env">): Promise<number> {
  const { displayer } = deps;
  let listed: ExecutionRecord[];
  try {
    listed = await deps.runDataStore.listExecutions();
  } catch (error) {
    if (!(error instanceof RunDataStoreError)) throw error;
    displayer.printError(`Can't read ${displayPath(deps.env.cwd, error.path)}: ${error.message}`);
    return 1;
  }
  const paint = displayer.paint();
  if (testCase !== undefined) listed = listed.filter((execution) => execution.testCase === testCase);
  if (json) {
    displayer.printJson(listed);
  } else if (listed.length === 0) {
    displayer.print(paint.dim(testCase === undefined ? "No executions recorded." : `No executions of ${testCase} recorded.`));
  } else {
    displayer.print(renderExecutions(listed, paint));
  }
  return 0;
}
