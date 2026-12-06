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

// Remeasuring past container runs: a new pass of every one of the task's measurements, as they are
// on disk now, each run in a new measurement container from its postrun image, without running its
// agent again: an execution's runs, or a test case's, of every past execution of it. Nothing is
// carried forward: the new pass becomes the run's `result`, stamped with its harness's collectors
// version; earlier passes are kept beside it, in `earlierResults`. Each run remeasured is then
// scored, at its new pass.
import { loadDeclaration } from "../../domain/config/declarationFile.ts";
import { loadMeasurements } from "../../domain/config/measurements.ts";
import { type Problem } from "../../domain/config/problems.ts";
import { loadProjectConfig } from "../../domain/config/projectConfig.ts";
import { findThunderjarRoot } from "../../domain/config/projectFiles.ts";
import { PARAMETERS } from "../../domain/config/projectLayout.ts";
import { loadTaskDescription } from "../../domain/config/taskDescription.ts";
import type { HarnessDeclaration } from "../../domain/declarations.ts";
import { runName } from "../../domain/executionSummary.ts";
import type { Collectors } from "../../domain/measurementContext.ts";
import { scoreAndRecord } from "../../domain/recordScores.ts";
import { remeasureContainerRun, skipReason, withNewResult } from "../../domain/remeasure.ts";
import { saveSummary } from "../../domain/saveSummary.ts";
import { instruments } from "../../instruments/instruments.ts";
import { moduleLogger } from "../../log/logger.ts";
import type { RecordedMeasure } from "../../services/RunDataStore/RunDataStore.ts";
import type { Services } from "../../services/Services.ts";
import { plural } from "../../utils/format.ts";

const log = moduleLogger("remeasure");

export type RemeasureOptions = {
  /** What every image and container name starts with, e.g. `thunderjar`. */
  imagePrefix: string;
  /** Also print the runs remeasured, skipped and failed, as JSON. */
  json?: boolean;
};

/** A container run, by its execution and its place in it, e.g. `1-1`. */
export type RunAt = { executionId: string; run: string };

/** Why runs were skipped: the reason, if they share one, else how many each, e.g. `2 postrun image purged, 1 never started`. */
function reasons(skipped: { reason: string }[]): string {
  const counts = Map.groupBy(skipped, ({ reason }) => reason);
  if (counts.size === 1) return [...counts.keys()][0]!;
  return [...counts].map(([reason, runs]) => `${runs.length} ${reason}`).join(", ");
}

/**
 * The `collectSkillsInvoked` and `collectToolCalls` of the harness folder `harness`, as it is on
 * disk now, each undefined if it has none or can't be loaded, e.g. it was deleted since the run:
 * `skillInvoked`, `toolCalled` and `fileRead` then skip.
 */
async function collectorsOf(deps: Pick<Services, "fs" | "moduleLoader">, root: string, harness: string): Promise<Collectors> {
  const problems: Problem[] = [];
  const declaration = (await loadDeclaration(deps, root, `${PARAMETERS}/harnessModels/${harness}/index.ts`, "declareHarness", problems)) as HarnessDeclaration | undefined;
  if (problems.length > 0) log.debug({ harness, problems }, "couldn't load the harness, so its skills invoked and tool calls can't be read");
  return { collectSkillsInvoked: declaration?.collectSkillsInvoked, collectToolCalls: declaration?.collectToolCalls, collectorsVersion: declaration?.collectorsVersion };
}

/**
 * Remeasures the container runs of `target`: an execution, by its ID, or else every past execution
 * of a test case, by its name, in the project `deps.env.cwd` is in. Prints what it remeasured,
 * skipped and couldn't, and returns the exit code: 1 if nothing is recorded of `target`, or a run
 * couldn't be remeasured. Throws a ConfigError if the project's config or measurements are wrong.
 */
export async function remeasure(
  target: string,
  { imagePrefix, json = false }: RemeasureOptions,
  deps: Pick<Services, "fs" | "moduleLoader" | "env" | "runDataStore" | "runtimeDocker" | "displayer" | "clock">,
): Promise<number> {
  const { runDataStore: store, displayer } = deps;
  const root = await findThunderjarRoot(deps, deps.env.cwd);
  // An execution by its ID, or else every execution of a test case, oldest first.
  const recorded = (await store.listExecutions()).toReversed();
  const byId = recorded.filter((execution) => execution.executionId === target);
  const executions = byId.length > 0 ? byId : recorded.filter((execution) => execution.testCase === target);
  if (executions.length === 0) {
    displayer.printError(`No execution or test case ${target} recorded. List the executions with \`thunderjar executions\`.`);
    return 1;
  }
  // Through the configured runtime, `runtimeDocker`, as `run` measured them, so a postrun image on a remote Docker host can be remeasured too.
  // The config is loaded here to say what's wrong with it, if anything is.
  await loadProjectConfig(deps, root);
  const remeasured: RunAt[] = [];
  const skipped: (RunAt & { reason: string })[] = [];
  const failed: (RunAt & { error: string })[] = [];
  const collectors = new Map<string, Promise<Collectors>>();
  const collectorOf = (harness: string) => collectors.get(harness) ?? collectors.set(harness, collectorsOf(deps, root, harness)).get(harness)!;
  for (const execution of executions) {
    const measurements = await loadMeasurements(deps, instruments, root, execution.task);
    const description = await loadTaskDescription(deps, root, execution.task);
    const measured = [];
    for (const run of await store.containerRunsOf(execution.executionId)) {
      const at: RunAt = { executionId: execution.executionId, run: runName(run) };
      const reason = skipReason(run);
      if (reason !== undefined) {
        skipped.push({ ...at, reason });
        continue;
      }
      let result: Record<string, RecordedMeasure>;
      try {
        result = await remeasureContainerRun(deps, instruments, run, measurements, imagePrefix, await collectorOf(run.harnessModel.harness));
      } catch (error) {
        // Docker couldn't start its measurement container, e.g. its postrun image was deleted
        // without being marked purged: the others may still be measured.
        const message = error instanceof Error ? error.message : String(error);
        log.warn({ ...at, postrunImage: run.postrunImage, error: message }, "couldn't remeasure");
        displayer.printError(`Couldn't remeasure ${at.executionId} ${at.run}: ${message}`);
        failed.push({ ...at, error: message });
        continue;
      }
      log.info({ ...at, result }, "remeasured");
      const record = withNewResult(run, result);
      await store.recordContainerRun(record);
      measured.push(record);
      remeasured.push(at);
    }
    await scoreAndRecord(store, instruments, {
      task: execution.task,
      ...(description === undefined ? {} : { description }),
      measurements,
      runs: measured,
      scoredAt: new Date(deps.clock.now()).toISOString(),
    });
    await saveSummary(store, execution);
  }
  const skips = skipped.length === 0 ? "" : `, skipped ${skipped.length} (${reasons(skipped)})`;
  displayer.print(`remeasured ${plural(remeasured.length, "run")}${skips}${failed.length === 0 ? "" : `, ${failed.length} failed`}`);
  for (const { executionId, run, reason } of skipped) displayer.print(`  ${executionId} ${run}  ${reason}`);
  if (json) displayer.printJson({ remeasured, skipped, failed });
  return failed.length > 0 ? 1 : 0;
}
