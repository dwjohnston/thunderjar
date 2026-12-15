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
// carries out what it returns, until every container run is done.
import type {
  AnySchedulerDeclaration,
  ContainerRunStatus,
  ExtraActionInProgress,
  PrerunImageStatus,
  ScheduledAction,
  SchedulerAction,
  SchedulerContainerRun,
  SchedulerPermutation,
  SchedulerPrerunImage,
} from "../../api/scheduler.ts";
import { moduleLogger } from "../../log/logger.ts";
import type { Clock } from "../../services/Clock/Clock.ts";
import type { PlannedRun, RunRecord } from "../types.ts";

const log = moduleLogger("scheduleLoop");

/** What the loop schedules, and how it carries out each built-in action. */
export type ScheduleLoopWork = {
  /** One per image, in plan order. */
  prerunImages: { id: string; image: string }[];
  /** In plan order. */
  containerRuns: { run: PlannedRun; prerunImageId: string }[];
  /** In plan order: passed to `schedule` as they are. */
  permutations: SchedulerPermutation[];
  /** Makes the image ready in the runtime. Rejects if it can't. */
  buildImage(id: string): Promise<void>;
  /** Runs it to the end. Shouldn't reject: a failure is an outcome. */
  startContainerRun(run: PlannedRun): Promise<RunRecord>;
  /** Records a container run that never started. */
  abandonContainerRun(run: PlannedRun): Promise<RunRecord>;
  uploadBacklog(): number;
};

export type ScheduleLoopResult = {
  /** Each container run's record, in plan order. */
  records: RunRecord[];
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

const FINAL: readonly ContainerRunStatus[] = ["completed", "failed", "abandoned"];

const statusOf = (record: RunRecord): ContainerRunStatus =>
  record.outcome === "completed" ? "completed" : record.outcome === "abandoned" ? "abandoned" : "failed";

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * - `schedule` is called once each extra state value has been read, then again after each sleep: the
 *   shortest `sleep` it returned, or `defaultSleepMs`. A change ends the sleep early: an image ready
 *   or failed, a container run or extra action finished, or an extra state value read.
 * - An action that can't be carried out is ignored: a build of an image that isn't `not-built`, or a
 *   start of a container run that isn't `not-run` or whose image isn't `ready`.
 * - It ends once every container run is done, or can't start as its image failed, and nothing is in
 *   progress. Container runs never started are then abandoned, in order.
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
    permutations: work.permutations,
    uploadBacklog: work.uploadBacklog(),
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
          work.buildImage(image.id).then(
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
        track(
          work
            .startContainerRun(entry.run)
            .catch((error: unknown): RunRecord => ({ runId: entry.run.runId, outcome: "crashed", startedAt, finishedAt: clock.now(), error: message(error) }))
            .then((record) => {
              entry.record = record;
              entry.status = statusOf(record);
            }),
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
    inFlight.size === 0 && runs.every(({ status, prerunImageId }) => FINAL.includes(status) || images.get(prerunImageId)?.status === "failed");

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
  if (failure !== undefined) throw failure;
  return { records: runs.map(({ record }) => record as RunRecord), imageFailures };
}
