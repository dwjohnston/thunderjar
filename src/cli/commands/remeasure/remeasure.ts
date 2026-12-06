/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Model: claude-opus-5-5
 * Session Id: session_01LCLeLiw2YB851n82Y1sd8t
 * Supervising engineer: David Johnston
 *
 *
 * Humans: add your notes here
 *
 *
 */

// `thunderjar remeasure <test case | execution>`: takes a new pass of every one of the task's
// measurements, as they are on disk now, of past container runs, each in a new measurement
// container from its postrun image, without running its agent again: an execution's runs, or a
// test case's, of every past execution of it. Nothing is carried forward: the new pass becomes the
// run's `result`, stamped with its harness's collectors version; earlier passes are kept beside it,
// in `earlierResults`. Each run remeasured is then scored, at its new pass.
import { instruments } from "../../../instruments/instruments.ts";
import type { Services } from "../../services.ts";
import { saveSummary } from "../../../domain/saveSummary.ts";
import { scoreAndRecord } from "../../../domain/recordScores.ts";
import { loadTaskDescription } from "../../../domain/config/taskDescription.ts";
import { Command } from "commander";
import type { HarnessDeclaration } from "../../../domain/declarations.ts";
import { PARAMETERS } from "../../../domain/config/projectLayout.ts";
import { loadDeclaration } from "../../../domain/config/declarationFile.ts";
import { type Problem } from "../../../domain/config/problems.ts";
import { findThunderjarRoot } from "../../../domain/config/projectFiles.ts";
import { loadMeasurements } from "../../../domain/config/measurements.ts";
import { loadProjectConfig } from "../../../domain/config/projectConfig.ts";
import { remoteRuntime } from "../../../services/Docker/dockerCli.ts";
import type { Collectors } from "../../../domain/measurementContext.ts";
import { remeasureContainerRun, remeasureRuntime, skipReason, withNewResult } from "../../../domain/remeasure.ts";
import { runName } from "../../../domain/executionSummary.ts";
import { moduleLogger } from "../../../log/logger.ts";
import type { RecordedMeasure } from "../../../services/RunDataStore/RunDataStore.ts";
import { reportingConfigErrors } from "../../configErrors.ts";
import { dataDirOption } from "../../dataDir.ts";
import { plural } from "../../../utils/format.ts";
import { imagePrefixOption } from "../../imagePrefix.ts";
import { jsonOption } from "../../json.ts";

/** The services a helper writes its output and exit code with. */
type Out = Pick<Services, "displayer" | "io" | "fs" | "moduleLoader" | "runDataStore" | "runDataStoreLocation">;

const log = moduleLogger("remeasure");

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

type Options = { dataDir?: string; imagePrefix: string; json?: boolean };

/** A container run, by its execution and its place in it, e.g. `1-1`. */
type RunAt = { executionId: string; run: string };

async function remeasure(services: Out, cwd: string, target: string, { imagePrefix, json = false }: Options): Promise<void> {
  const root = await findThunderjarRoot(services, cwd);
  const { runDataStore: store } = services;
  // An execution by its ID, or else every execution of a test case, oldest first.
  const recorded = (await store.listExecutions()).toReversed();
  const byId = recorded.filter((execution) => execution.executionId === target);
  const executions = byId.length > 0 ? byId : recorded.filter((execution) => execution.testCase === target);
  if (executions.length === 0) {
    services.displayer.printError(`No execution or test case ${target} recorded. List the executions with \`thunderjar executions\`.`);
    services.io.setExitCode(1);
    return;
  }
  // Through the configured runtime, as `run` measured them, so a postrun image on a remote Docker host can be remeasured too.
  const { runtime: configured } = await loadProjectConfig(services, root);
  const runtime = configured === null ? remeasureRuntime() : remoteRuntime(configured.command);
  const remeasured: RunAt[] = [];
  const skipped: (RunAt & { reason: string })[] = [];
  const failed: (RunAt & { error: string })[] = [];
  const collectors = new Map<string, Promise<Collectors>>();
  const collectorOf = (harness: string) => collectors.get(harness) ?? collectors.set(harness, collectorsOf(services, root, harness)).get(harness)!;
  for (const execution of executions) {
    const measurements = await loadMeasurements(services, instruments, root, execution.task);
    const description = await loadTaskDescription(services, root, execution.task);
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
        result = await remeasureContainerRun(run, measurements, imagePrefix, runtime, await collectorOf(run.harnessModel.harness));
      } catch (error) {
        // Docker couldn't start its measurement container, e.g. its postrun image was deleted
        // without being marked purged: the others may still be measured.
        const message = error instanceof Error ? error.message : String(error);
        log.warn({ ...at, postrunImage: run.postrunImage, error: message }, "couldn't remeasure");
        services.displayer.printError(`Couldn't remeasure ${at.executionId} ${at.run}: ${message}`);
        failed.push({ ...at, error: message });
        continue;
      }
      log.info({ ...at, result }, "remeasured");
      const record = withNewResult(run, result);
      await store.recordContainerRun(record);
      measured.push(record);
      remeasured.push(at);
    }
    await scoreAndRecord(store, {
      task: execution.task,
      ...(description === undefined ? {} : { description }),
      measurements,
      runs: measured,
      scoredAt: new Date().toISOString(),
    });
    await saveSummary(store, execution);
  }
  if (failed.length > 0) services.io.setExitCode(1);
  const skips = skipped.length === 0 ? "" : `, skipped ${skipped.length} (${reasons(skipped)})`;
  services.displayer.print(`remeasured ${plural(remeasured.length, "run")}${skips}${failed.length === 0 ? "" : `, ${failed.length} failed`}`);
  for (const { executionId, run, reason } of skipped) services.displayer.print(`  ${executionId} ${run}  ${reason}`);
  if (json) services.displayer.printJson({ remeasured, skipped, failed });
}

export function createRemeasureCommand(services: Services): Command {
  return new Command("remeasure")
    .description(
      "Take a new pass of every one of the task's measurements, as they are on disk now, of past container runs, without running their agents again: each run is measured in a new measurement container from its postrun image, with its harness's collectors as they are now, and scored. Nothing is carried forward: the new pass is what `show` shows; earlier passes are kept beside it.",
    )
    .argument("<test case | execution>", "an execution's ID, as listed by `thunderjar executions`, or a test case's name, for every past execution of it")
    .addOption(dataDirOption())
    .addOption(imagePrefixOption())
    .addOption(jsonOption())
    .action(
      reportingConfigErrors(services, async (target: string, options: Options) => {
        await remeasure(services, services.env.cwd, target, options);
      }),
    );
}
