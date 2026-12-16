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

// Level 2: plan the execution, then build its images, then run it, stopping early for the mode.
import { addNote, updateRun } from "../../services/ApplicationState/ApplicationState.ts";
import { declareScheduler } from "../../api/scheduler.ts";
import { createImagePreparer, type ImagePreparer } from "../ensureImages/ensureImages.ts";
import { runHook } from "../hooks/hooks.ts";
import { plan } from "../plan/plan.ts";
import { runManifest } from "../runManifest/runManifest.ts";
import { scheduleLoop } from "../scheduleLoop/scheduleLoop.ts";
import type { Dependencies, Manifest, RunMode, RunRecord, TestCaseConfig } from "../types.ts";

/**
 * Around everything but a dry run, the runtime's `beforeExecution` and `afterExecution` run, the
 * second however it ended. A `beforeExecution` that fails is thrown, as a RuntimeHookError; an
 * `afterExecution` that fails is the state's `error`, so what the execution did still comes back.
 */
export async function runTestCase(config: TestCaseConfig, deps: Dependencies, mode: RunMode = "full"): Promise<RunRecord[] | undefined> {
  const manifest = plan(config, { concurrency: config.concurrency, executionId: deps.random.ulid() });
  deps.tracer.annotate(deps.tracer.root, { "thunderjar.execution_id": manifest.executionId, "thunderjar.runs": manifest.runs.length, "thunderjar.mode": mode });
  deps.state.update(updateRun((run) => ({ ...run, manifest, ...(mode !== "full" && { mode }) })));
  if (mode === "dry-run") return; // the displayer shows it
  await runHook("beforeExecution", manifest, config);
  try {
    // The scheduler builds the images, so a container run starts once its own image is ready.
    // Which the runtime has is found first, so a runtime that can't be reached stops it before anything is recorded.
    const images = createImagePreparer(manifest, config, deps);
    await images.inspect();
    if (mode === "build-only") return await buildOnly(manifest, config, deps, images);
    return await runManifest(manifest, config, deps, images);
  } finally {
    await runHook("afterExecution", manifest, config).catch((error: unknown) => {
      const why = `The runtime's afterExecution failed: ${error instanceof Error ? error.message : String(error)}`;
      deps.state.update(updateRun((run) => ({ ...addNote(run, why), error: run.error ?? why })));
    });
  }
}

/** Builds every image, as the schedule loop of a full run would, but with no container runs. Ignores the config's scheduler. */
const buildEveryImage = (builds: number) =>
  declareScheduler({
    schedule: ({ prerunImages }, actions) => {
      const building = prerunImages.filter(({ status }) => status === "building" || status === "pulling" || status === "pushing").length;
      return prerunImages
        .filter(({ status }) => status === "not-built")
        .slice(0, Math.max(0, builds - building))
        .map(actions.buildImage);
    },
  });

/** Makes every image ready, `buildConcurrency` at a time, then throws the first that failed. */
async function buildOnly(manifest: Manifest, config: TestCaseConfig, deps: Dependencies, images: ImagePreparer): Promise<undefined> {
  const notBuilt = (): never => {
    throw new Error("a build-only run has no container runs");
  };
  const started = new Set<string>();
  const { imageFailures } = await scheduleLoop(
    buildEveryImage(manifest.buildConcurrency),
    {
      prerunImages: images.images.map(({ imageHash, prerunImage }) => ({ id: imageHash, image: prerunImage })),
      containerRuns: [],
      permutations: [],
      buildImage: (id, progress) => {
        started.add(id);
        return images.ensure(id, progress);
      },
      startContainerRun: notBuilt,
      abandonContainerRun: notBuilt,
    },
    { clock: deps.clock, stop: deps.interrupts.forceQuit, defaultSleepMs: config.schedulerSleepMs },
  );
  const [failure] = imageFailures;
  if (failure !== undefined) throw failure.error;
  // After Ctrl+C, those that didn't start are marked skipped: `ensure` builds nothing once it's pressed.
  const skipped = images.images.filter(({ imageHash }) => !started.has(imageHash));
  if (deps.interrupts.forceQuit.aborted) await Promise.all(skipped.map(({ imageHash }) => images.ensure(imageHash)));
  return undefined;
}
