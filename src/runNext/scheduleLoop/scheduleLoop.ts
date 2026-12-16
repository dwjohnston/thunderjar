/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Model: claude-opus-5-5
 * Session Id: session_01LCLeLjwKRuN66i2N9D8YCG
 * Supervising engineer: Claude
 *
 *
 * Humans: add your notes here
 *
 *
 */

// Runs a user's scheduler: calls `schedule(state, actions)` with the execution as it is now, and
// carries out what it returns, until every container run, post-run image push and measurement run is done.
import type {
  AnySchedulerDeclaration,
  ContainerRunStatus,
  ExtraActionInProgress,
  MeasurementRunStatus,
  PostrunImageStatus,
  PrerunImageStatus,
  ScheduledAction,
  SchedulerAction,
  SchedulerContainerRun,
  SchedulerMeasurementRun,
  SchedulerPermutation,
  SchedulerPostrunImage,
  SchedulerPrerunImage,
} from "../../api/scheduler.ts";
import { moduleLogger } from "../../log/logger.ts";
import type { Clock } from "../../services/Clock/Clock.ts";
import type { PlannedRun, RunRecord } from "../types.ts";

const log = moduleLogger("scheduleLoop");

/** Measuring a committed container run, once the scheduler starts it. */
export type MeasurementWork = {
  /** Measures it and records the measures. Its run's record, with them or with why not. Shouldn't reject. */
  start(): Promise<RunRecord>;
  /** Records it as never measured: Ctrl+C, or the scheduler stopped, before it started. */
  abandon(): Promise<RunRecord>;
};

/** Pushing a committed container run's post-run image, once the scheduler starts it. */
export type PushWork = {
  /** Whether it was pushed. Shouldn't reject. */
  start(): Promise<boolean>;
  /** Records it as never pushed. */
  abandon(): void;
};

/** What a container run leaves for later, once its agent has ended and it's committed and recorded. */
export type ContainerRunDone = {
  record: RunRecord;
  /** Absent if nothing was committed: it never started, or was abandoned. */
  postrunImage?: {
    image: string;
    /** Absent without an image store: it's `local`. */
    push?: PushWork;
  };
  /** Absent unless its agent completed and the task has measurements. */
  measurement?: MeasurementWork;
};

/** What the loop schedules, and how it carries out each built-in action. */
export type ScheduleLoopWork = {
  /** One per image, in plan order. */
  prerunImages: { id: string; image: string }[];
  /** In plan order. */
  containerRuns: { run: PlannedRun; prerunImageId: string }[];
  /** In plan order: passed to `schedule` as they are. */
  permutations: SchedulerPermutation[];
  /** Makes the image ready in the runtime, telling `progress` as it goes. Rejects if it can't. */
  buildImage(id: string, progress: (status: "building" | "pulling" | "pushing") => void): Promise<void>;
  /** Runs its agent, then commits and records it, telling `progress` when it starts committing. Shouldn't reject: a failure is an outcome. */
  startContainerRun(run: PlannedRun, progress: { committing(): void }): Promise<ContainerRunDone>;
  /** Records a container run that never started. */
  abandonContainerRun(run: PlannedRun): Promise<RunRecord>;
};

export type ScheduleLoopResult = {
  /** Each container run's record, in plan order: with its measures, once measured. */
  records: RunRecord[];
  /** The run IDs of the post-run images that weren't pushed. */
  pushFailures: string[];
  /** Each image that couldn't be made ready. Its container runs were abandoned. */
  imageFailures: { id: string; error: unknown }[];
};

export type ScheduleLoopOptions = {
  clock: Clock;
  /** Once it aborts, nothing more starts. */
  stop: AbortSignal;
  /** How long it waits between calls to `schedule` when it returns no `sleep`. */
  defaultSleepMs: number;
  /** How long nothing may be in progress, with nothing started, before the scheduler counts as stalled. Default 10 minutes. */
  stallAfterMs?: number;
};

const FINAL: readonly ContainerRunStatus[] = ["completed", "crashed", "timedOut", "abandoned"];
const PUSHES_FINAL: readonly PostrunImageStatus[] = ["pushed", "failed", "local"];
const MEASUREMENTS_FINAL: readonly MeasurementRunStatus[] = ["measured", "failed"];

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * - `schedule` is called once each extra state value has been read, then again after each sleep: the
 *   shortest `sleep` it returned, or `defaultSleepMs`. A change ends the sleep early: an image ready
 *   or failed, a container run or extra action finished, or an extra state value read.
 * - An action that can't be carried out is ignored: a build of an image that isn't `not-built`, a
 *   start of a container run that isn't `not-run` or whose image isn't `ready`, or a push or
 *   measurement run that isn't `ready`.
 * - A committed container run adds its post-run image, and, if its agent completed and there's
 *   something to measure, its measurement run.
 * - It ends once every image is ready or failed, every container run is done, or can't start as its
 *   image failed, every post-run image and measurement run is done, and nothing is in progress.
 * - Once `stop` aborts, or `schedule` throws or stalls, nothing more starts: what's in progress
 *   finishes, the rest are abandoned, and then a throw or stall is thrown.
 */
export async function scheduleLoop(scheduler: AnySchedulerDeclaration, work: ScheduleLoopWork, options: ScheduleLoopOptions): Promise<ScheduleLoopResult> {
  const { clock, stop, defaultSleepMs, stallAfterMs = 10 * 60_000 } = options;

  const images = new Map(work.prerunImages.map(({ id, image }) => [id, { id, image, status: "not-built" as PrerunImageStatus }]));
  const runs = work.containerRuns.map(({ run, prerunImageId }) => ({
    run,
    prerunImageId,
    status: "not-run" as ContainerRunStatus,
    startedAt: undefined as number | undefined,
    record: undefined as RunRecord | undefined,
  }));
  const runById = new Map(runs.map((entry) => [entry.run.runId, entry]));
  // Produced as container runs are committed, in the order they are.
  const postrunImages: { runId: string; image: string; status: PostrunImageStatus; push?: PushWork }[] = [];
  const measurementRuns: { runId: string; status: MeasurementRunStatus; work: MeasurementWork }[] = [];
  const imageFailures: ScheduleLoopResult["imageFailures"] = [];
  const extraInProgress: ExtraActionInProgress[] = [];
  const inFlight = new Set<Promise<unknown>>();
  // Ends a wait early: something changed.
  let changed = Promise.withResolvers<void>();
  const wake = () => changed.resolve();
  stop.addEventListener("abort", wake);
  /** Keeps `promise` in progress until it settles, then wakes the loop. */
  const track = (promise: Promise<unknown>) => {
    inFlight.add(promise);
    void promise.finally(() => {
      inFlight.delete(promise);
      wake();
    });
  };


  // Extra state: read once up front, then on each one's timer.
  const extraState = Object.entries(scheduler.extraState ?? {}) as [string, { every: number; read: () => unknown }][];
  const extraValues: Record<string, unknown> = {};
  const timers = new Map<string, ReturnType<Clock["setTimeout"]>>();
  let ended = false;
  const read = async (key: string, entry: { read: () => unknown }) => {
    try {
      extraValues[key] = await entry.read();
      return true;
    } catch (error) {
      log.warn({ key, err: error }, "couldn't read extra state: keeping its last value");
      return false;
    }
  };
  const readOnTimer = (key: string, entry: { every: number; read: () => unknown }) => {
    timers.set(
      key,
      clock.setTimeout(async () => {
        if (await read(key, entry)) wake();
        if (!ended) readOnTimer(key, entry);
      }, entry.every),
    );
  };
  await Promise.all(extraState.map(([key, entry]) => read(key, entry)));
  for (const [key, entry] of extraState) readOnTimer(key, entry);

  const extraActions = (scheduler.extraActions ?? {}) as Record<string, (...args: unknown[]) => unknown>;
  const actions: Record<string, (...args: never[]) => SchedulerAction> = {
    buildImage: (image: Pick<SchedulerPrerunImage, "id">) => ({ kind: "buildImage", prerunImageId: image.id }),
    startContainerRun: (run: Pick<SchedulerContainerRun, "runId">) => ({ kind: "startContainerRun", runId: run.runId }),
    pushPostrunImage: (image: Pick<SchedulerPostrunImage, "runId">) => ({ kind: "pushPostrunImage", runId: image.runId }),
    startMeasurementRun: (run: Pick<SchedulerMeasurementRun, "runId">) => ({ kind: "startMeasurementRun", runId: run.runId }),
    sleep: (ms: number) => ({ kind: "sleep", ms }),
  };
  for (const name of Object.keys(extraActions)) actions[name] = (...args: unknown[]) => ({ kind: "extra", name, args });

  const stateNow = () => ({
    ...extraValues,
    now: clock.now(),
    prerunImages: [...images.values()].map(({ id, image, status }) => ({ id, image, status })),
    containerRuns: runs.map(({ run, prerunImageId, status, startedAt }) => ({
      runId: run.runId,
      permutationHash: run.permutationHash,
      iteration: run.iteration,
      prerunImageId,
      status,
      ...(startedAt !== undefined && { startedAt }),
    })),
    postrunImages: postrunImages.map(({ runId, image, status }) => ({ runId, image, status })),
    measurementRuns: measurementRuns.map(({ runId, status }) => ({ runId, status })),
    permutations: work.permutations,
    extraActionsInProgress: extraInProgress.map(({ name, args }) => ({ name, args: [...args] })),
  });

  /** Carries out `action` if it can. Whether it started something. */
  const carryOut = (action: SchedulerAction): boolean => {
    switch (action.kind) {
      case "buildImage": {
        const image = images.get(action.prerunImageId);
        if (image === undefined || image.status !== "not-built") return false;
        image.status = "building";
        track(
          work.buildImage(image.id, (status) => {
            image.status = status;
            wake();
          }).then(
            () => {
              image.status = "ready";
            },
            (error: unknown) => {
              image.status = "failed";
              imageFailures.push({ id: image.id, error });
              log.warn({ image: image.image, err: error }, "image failed: its container runs won't start");
            },
          ),
        );
        return true;
      }
      case "startContainerRun": {
        const entry = runById.get(action.runId);
        if (entry === undefined || entry.status !== "not-run" || images.get(entry.prerunImageId)?.status !== "ready") return false;
        const startedAt = clock.now();
        entry.status = "running";
        entry.startedAt = startedAt;
        const committing = () => {
          if (entry.status === "running") entry.status = "committing";
          wake();
        };
        track(
          work
            .startContainerRun(entry.run, { committing })
            .catch((error: unknown): ContainerRunDone => ({ record: { runId: entry.run.runId, outcome: "crashed", startedAt, finishedAt: clock.now(), error: message(error) } }))
            .then(({ record, postrunImage, measurement }) => {
              entry.record = record;
              entry.status = record.outcome;
              if (postrunImage !== undefined) {
                const { image, push } = postrunImage;
                postrunImages.push({ runId: entry.run.runId, image, status: push === undefined ? "local" : "ready", ...(push !== undefined && { push }) });
              }
              if (measurement !== undefined) measurementRuns.push({ runId: entry.run.runId, status: "ready", work: measurement });
            }),
        );
        return true;
      }
      case "pushPostrunImage": {
        const image = postrunImages.find(({ runId }) => runId === action.runId);
        if (image?.push === undefined || image.status !== "ready") return false;
        image.status = "pushing";
        track(
          image.push.start().then(
            (pushed) => {
              image.status = pushed ? "pushed" : "failed";
            },
            (error: unknown) => {
              image.status = "failed";
              log.error({ runId: image.runId, err: error }, "pushing a post-run image threw");
            },
          ),
        );
        return true;
      }
      case "startMeasurementRun": {
        const measurement = measurementRuns.find(({ runId }) => runId === action.runId);
        const entry = runById.get(action.runId);
        if (measurement === undefined || entry === undefined || measurement.status !== "ready") return false;
        measurement.status = "measuring";
        track(
          measurement.work.start().then(
            (record) => {
              entry.record = record;
              measurement.status = record.error === undefined ? "measured" : "failed";
            },
            (error: unknown) => {
              entry.record = { ...(entry.record as RunRecord), error: message(error) };
              measurement.status = "failed";
            },
          ),
        );
        return true;
      }
      case "extra": {
        const fn = extraActions[action.name];
        if (fn === undefined) return false;
        const progress = { name: action.name, args: action.args };
        extraInProgress.push(progress);
        track(
          (async () => fn(...action.args))()
            .catch((error: unknown) => log.warn({ action: action.name, err: error }, "extra action failed"))
            .finally(() => {
              extraInProgress.splice(extraInProgress.indexOf(progress), 1);
            }),
        );
        return true;
      }
      case "sleep":
        return false;
    }
  };

  const done = () =>
    inFlight.size === 0 &&
    [...images.values()].every(({ status }) => status === "ready" || status === "failed") &&
    runs.every(({ status, prerunImageId }) => FINAL.includes(status) || images.get(prerunImageId)?.status === "failed") &&
    postrunImages.every(({ status }) => PUSHES_FINAL.includes(status)) &&
    measurementRuns.every(({ status }) => MEASUREMENTS_FINAL.includes(status));

  let failure: unknown;
  let idleSince: number | undefined;
  try {
    while (!stop.aborted && !done()) {
      changed = Promise.withResolvers<void>();
      const returned: readonly ScheduledAction[] = scheduler.schedule(stateNow() as never, actions as never);
      const asked = returned.filter((action): action is SchedulerAction => typeof action === "object" && action !== null);
      const started = asked.map(carryOut).some(Boolean);

      if (started || inFlight.size > 0) idleSince = undefined;
      else {
        idleSince ??= clock.now();
        if (clock.now() - idleSince >= stallAfterMs) {
          throw new Error(`The scheduler stalled: for ${stallAfterMs} ms, nothing was in progress and it started nothing.`);
        }
      }
      if (done()) break;

      const sleeps = asked.flatMap((action) => (action.kind === "sleep" ? [action.ms] : []));
      const ms = sleeps.length > 0 ? Math.max(0, Math.min(...sleeps)) : defaultSleepMs;
      const timer = clock.setTimeout(wake, ms);
      await changed.promise;
      clock.clearTimeout(timer);
    }
  } catch (error) {
    failure = error;
    log.error({ err: error }, "the scheduler failed: nothing more starts");
  } finally {
    ended = true;
    for (const timer of timers.values()) clock.clearTimeout(timer);
    stop.removeEventListener("abort", wake);
  }

  // A copy: what settles leaves the set as it goes.
  while (inFlight.size > 0) await Promise.allSettled(Array.from(inFlight));
  for (const entry of runs) {
    if (entry.record !== undefined) continue;
    entry.record = await work.abandonContainerRun(entry.run);
    entry.status = "abandoned";
  }
  for (const measurement of measurementRuns) {
    if (measurement.status !== "ready") continue;
    const entry = runById.get(measurement.runId);
    if (entry !== undefined) entry.record = await measurement.work.abandon();
    measurement.status = "failed";
  }
  for (const image of postrunImages) {
    if (image.status !== "ready") continue;
    image.push?.abandon();
    image.status = "failed";
  }
  if (failure !== undefined) throw failure;
  const pushFailures = postrunImages.filter(({ status }) => status === "failed").map(({ runId }) => runId);
  return { records: runs.map(({ record }) => record as RunRecord), pushFailures, imageFailures };
}
