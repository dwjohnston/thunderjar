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

// Level 3: run every planned run, measure it and push its image, as the scheduler says.
import { hasOverrides } from "../../config/overrides.ts";
import { matrixShape, parsePair } from "../../config/permutations.ts";
import { executionContainerPrefix } from "../../execution/images.ts";
import { saveSummary } from "../../execution/saveSummary.ts";
import { scoreAndRecord } from "../../execution/recordScores.ts";
import { moduleLogger } from "../../log/logger.ts";
import { patchRun, setUploadBacklog, updateRun } from "../../services/ApplicationState/ApplicationState.ts";
import type { ExecutionRecord, ExecutionStatus, RunDataStore } from "../../services/RunDataStore/RunDataStore.ts";
import type { SchedulerPermutation } from "../../api/scheduler.ts";
import { abandonRun, startContainerRun } from "../runPermutation/runPermutation.ts";
import { pipelinedScheduler } from "../../api/scheduler.ts";
import { createImagePreparer, type ImagePreparer } from "../ensureImages/ensureImages.ts";
import { type ContainerRunDone, scheduleLoop } from "../scheduleLoop/scheduleLoop.ts";
import type { Dependencies, Manifest, RunRecord, TestCaseConfig } from "../types.ts";
import { CANCELLED, notPushed, pushPostrunImage } from "../uploadQueue/uploadQueue.ts";

const log = moduleLogger("runNext");

/**
 * Records the execution as `running`, then has the scheduler build the images, start the container
 * runs, measure them and push their post-run images. Records it as `complete`, or `failed` if any
 * run didn't complete, anything failed under one, an image couldn't be pushed, or it was
 * interrupted. Throws a RunDataStoreError if the execution can't be recorded.
 *
 * After `forceQuit`, nothing starts: container runs that never did are recorded as abandoned, and
 * so are measurement runs and pushes.
 *
 * `config` is here for what a run needs and the manifest leaves out: its harness's functions and
 * the task's measurements.
 */
export async function runManifest(
  manifest: Manifest,
  config: TestCaseConfig,
  deps: Dependencies,
  /** Made here if not given. */
  prepared?: ImagePreparer,
): Promise<RunRecord[]> {
  const { clock, state, runStore, runtimeDocker } = deps;
  const { forceQuit } = deps.interrupts;
  // Post-run images committed but not yet pushed, for the display.
  let uploadBacklog = 0;
  const backlogChanged = (by: number) => {
    uploadBacklog += by;
    state.update(updateRun((run) => setUploadBacklog(run, uploadBacklog)));
  };

  /** Logs how much disk the runtime's Docker uses: only for a runtime that isn't this machine, whose disk nobody watches. */
  const logDiskUsage = async (when: "before" | "after") => {
    if (deps.hostDocker === runtimeDocker) return;
    await runtimeDocker
      .diskUsage()
      .then((usage) => log.info({ executionId: manifest.executionId, when, usage }, "runtime disk usage"))
      .catch((error: unknown) => log.debug({ err: error }, "couldn't read the runtime's disk usage"));
  };
  await logDiskUsage("before");

  const startedAt = new Date(clock.now()).toISOString();
  const executionRecord = (status: ExecutionStatus, finishedAt?: string): ExecutionRecord => ({
    executionId: manifest.executionId,
    testCase: manifest.testCaseName,
    task: manifest.task,
    startedAt,
    ...(finishedAt !== undefined && { finishedAt }),
    status,
    matrix: { shape: matrixShape(config), permutations: manifest.permutations.length, iterations: config.iterations },
    ...(hasOverrides(manifest.overrides) && { overrides: manifest.overrides }),
  });
  const record = async (execution: ExecutionRecord) => {
    await deps.tracer.span("record execution", { attributes: { "thunderjar.status": execution.status } }, () => runStore.recordExecution(execution));
    state.update(updateRun((run) => ({ ...run, execution })));
  };

  // The summary is saved after each container run is recorded, so a page reading it, e.g. from
  // Supabase, shows the execution as it goes, and once more when it ends. One save at a time, in
  // order, so a slow early save never overwrites a later one with fewer runs.
  let saving = Promise.resolve();
  const save = (execution: ExecutionRecord) =>
    (saving = saving.then(() => deps.tracer.span("save summary", {}, () => saveSummary(runStore, execution))));
  const runDeps = {
    ...deps,
    runStore: {
      recordExecution: (record) => runStore.recordExecution(record),
      recordContainerRun: async (record) => {
        await runStore.recordContainerRun(record);
        // Its own runs only: earlier runs of the task are rescored on demand, by `thunderjar rescore`.
        await scoreAndRecord(runStore, {
          task: manifest.task,
          ...(config.taskDescription === undefined ? {} : { description: config.taskDescription }),
          measurements: config.measurements,
          runs: [record],
          scoredAt: new Date(clock.now()).toISOString(),
        });
        void save(executionRecord("running"));
      },
      recordSummary: (executionId, saved) => runStore.recordSummary(executionId, saved),
      listExecutions: () => runStore.listExecutions(),
      getExecution: (executionId) => runStore.getExecution(executionId),
      executionsPage: (query) => runStore.executionsPage(query),
      containerRunsOf: (executionId) => runStore.containerRunsOf(executionId),
      markPostrunsPurged: (executionId, purge, runs) => runStore.markPostrunsPurged(executionId, purge, runs),
      recordScores: (scoring) => runStore.recordScores(scoring),
      scoresOf: (executionId) => runStore.scoresOf(executionId),
      comparisonOf: (task, metricsHash) => runStore.comparisonOf(task, metricsHash),
      check: () => runStore.check(),
    } satisfies RunDataStore,
  };

  state.update(updateRun((run) => manifest.runs.reduce((queued, { runId }) => patchRun(queued, runId, { status: "queued" }), run)));
  log.info({ executionId: manifest.executionId, testCase: manifest.testCaseName, runs: manifest.runs.length, concurrency: manifest.concurrency }, "execution starting");
  await record(executionRecord("running"));

  let records: RunRecord[] = [];
  let failure: unknown;
  let imageFailure: { error: unknown } | undefined;
  let pushFailures: string[] = [];
  try {
    const context = { manifest, config };
    // Without one in the config, the built-in scheduler: each container run starts once its own image is ready.
    const scheduler =
      config.scheduler ??
      pipelinedScheduler({
        concurrency: manifest.concurrency,
        builds: manifest.buildConcurrency,
        pushes: deps.settings.uploadConcurrency,
        cacheWarmupMs: deps.settings.cacheWarmupMs,
        uploadBacklogCap: deps.settings.uploadBacklogCap,
      });
    // The scheduler builds the images too, so a container run can start before every image is ready.
    const images = prepared ?? createImagePreparer(manifest, config, deps);
    const imageOf = new Map(manifest.permutations.map(({ number, imageHash }) => [number, imageHash]));
    const result = await scheduleLoop(
      scheduler,
      {
        prerunImages: images.images.map(({ imageHash, prerunImage }) => ({ id: imageHash, image: prerunImage })),
        containerRuns: manifest.runs.map((run) => ({ run, prerunImageId: imageOf.get(run.permutation) as string })),
        permutations: schedulerPermutations(manifest),
        buildImage: (id, progress) => images.ensure(id, progress),
        startContainerRun: async (run, progress): Promise<ContainerRunDone> => {
          const { record, committed, measurement } = await startContainerRun(run, context, runDeps, progress);
          if (committed === undefined) return { record, ...(measurement !== undefined && { measurement }) };
          const { image, reference } = committed;
          if (reference === undefined) return { record, postrunImage: { image }, ...(measurement !== undefined && { measurement }) };
          const pushing = { runId: run.runId, image, reference };
          backlogChanged(1);
          const push = {
            start: async () => {
              const reason = await pushPostrunImage(pushing, runtimeDocker, deps, forceQuit);
              backlogChanged(-1);
              return reason === undefined;
            },
            abandon: () => {
              state.update(updateRun((s) => patchRun(s, run.runId, { error: notPushed(pushing, CANCELLED) })));
              backlogChanged(-1);
            },
          };
          return { record, postrunImage: { image, push }, ...(measurement !== undefined && { measurement }) };
        },
        abandonContainerRun: (run) => abandonRun(run, context, runDeps, "beforeStart"),
      },
      { clock, stop: forceQuit, defaultSleepMs: config.schedulerSleepMs },
    );
    records = result.records;
    pushFailures = result.pushFailures;
    imageFailure = result.imageFailures[0];
    // Thrown once the container runs that could run have, and their images have been pushed.
    if (imageFailure !== undefined) throw imageFailure.error;
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    // A container given up on before it started may have been made since, too late to be removed with its run.
    if (records.some(({ containerRun }) => containerRun?.execution.failedToStart !== undefined)) {
      await runtimeDocker
        .removeContainersNamed(executionContainerPrefix(manifest.executionId, manifest.imagePrefix))
        .then((removed) => removed.length > 0 && log.warn({ removed }, "removed containers that started too late"))
        .catch((error: unknown) => log.warn({ err: error }, "couldn't look for containers that started too late"));
    }
    await logDiskUsage("after");
    const clean =
      failure === undefined &&
      !forceQuit.aborted &&
      records.length === manifest.runs.length &&
      records.every(({ outcome, error }) => outcome === "completed" && error === undefined) &&
      pushFailures.length === 0;
    const status: ExecutionStatus = clean ? "complete" : "failed";
    const finished = executionRecord(status, new Date(clock.now()).toISOString());
    await record(finished);
    await save(finished);
    log.info({ executionId: manifest.executionId, status }, "execution finished");
  }
  return records;
}

/** What the config's scheduler is told about each permutation, e.g. so it can pace the runs that share a model. */
function schedulerPermutations(manifest: Manifest): SchedulerPermutation[] {
  return manifest.permutations.map((permutation) => {
    const parameters = Object.fromEntries(permutation.parameters.map(({ layer, value }) => [layer, value]));
    const harnessModel = parameters["harnessModel"] ?? "";
    return {
      hash: permutation.hash,
      harnessModel,
      harness: parsePair(harnessModel).harness,
      harnessVersion: permutation.harnessVersion,
      modelId: permutation.modelId,
      apiKeys: [...permutation.env],
      parameters,
      task: manifest.task,
    };
  });
}
