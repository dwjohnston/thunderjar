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

import { describe, expect, test } from "bun:test";
import {
  type BuiltInSchedulerActions,
  type BuiltInSchedulerState,
  type ContainerRunStatus,
  type PrerunImageStatus,
  pipelinedScheduler,
  type SchedulerAction,
} from "./scheduler.ts";

const actions: BuiltInSchedulerActions = {
  buildImage: (image) => ({ kind: "buildImage", prerunImageId: image.id }),
  startContainerRun: (run) => ({ kind: "startContainerRun", runId: run.runId }),
  sleep: (ms) => ({ kind: "sleep", ms }),
};

/** A state of images `a`, `b`, … with these statuses, and runs given as `[runId, permutation, image, status, startedAt?]`. */
function state(
  images: PrerunImageStatus[],
  runs: [string, string, string, ContainerRunStatus, number?][],
  more: Partial<BuiltInSchedulerState> = {},
): BuiltInSchedulerState {
  return {
    now: 10_000,
    uploadBacklog: 0,
    permutations: [],
    extraActionsInProgress: [],
    prerunImages: images.map((status, i) => ({ id: "abcdefgh"[i]!, image: `image-${i}`, status })),
    containerRuns: runs.map(([runId, permutationHash, prerunImageId, status, startedAt], i) => ({
      runId,
      permutationHash,
      iteration: i + 1,
      prerunImageId,
      status,
      ...(startedAt !== undefined && { startedAt }),
    })),
    ...more,
  };
}

/** What `actions` asks for, as `build a` or `start r1`. */
const described = (asked: readonly (SchedulerAction | false | null | undefined)[]) =>
  asked.flatMap((action) => {
    if (!action) return [];
    if (action.kind === "buildImage") return [`build ${action.prerunImageId}`];
    if (action.kind === "startContainerRun") return [`start ${action.runId}`];
    return [action.kind];
  });

const schedule = (options: Parameters<typeof pipelinedScheduler>[0], given: BuiltInSchedulerState) =>
  described(pipelinedScheduler(options).schedule(given, actions));

describe(pipelinedScheduler, () => {
  test("builds images in order, up to `builds` at a time", () => {
    expect(schedule({ concurrency: 1, builds: 2 }, state(["building", "not-built", "not-built"], []))).toEqual(["build b"]);
  });

  test("starts a container run whose image is ready while later images still build", () => {
    expect(schedule({ concurrency: 2 }, state(["ready", "building"], [["r1", "p1", "a", "not-run"], ["r2", "p2", "b", "not-run"]]))).toEqual(["start r1"]);
  });

  test("skips past a container run whose image isn't ready, up to the concurrency", () => {
    const given = state(["building", "ready"], [["r1", "p1", "a", "not-run"], ["r2", "p2", "b", "not-run"], ["r3", "p3", "b", "not-run"], ["r4", "p4", "b", "not-run"]]);

    expect(schedule({ concurrency: 2 }, given)).toEqual(["start r2", "start r3"]);
  });

  test("counts the container runs already running against the concurrency", () => {
    expect(schedule({ concurrency: 2 }, state(["ready"], [["r1", "p1", "a", "running", 0], ["r2", "p2", "a", "not-run"], ["r3", "p3", "a", "not-run"]]))).toEqual([
      "start r2",
    ]);
  });

  describe("cache warm-up", () => {
    test("a permutation's first container run starts on its own", () => {
      expect(schedule({ concurrency: 3 }, state(["ready"], [["r1", "p1", "a", "not-run"], ["r2", "p1", "a", "not-run"]]))).toEqual(["start r1"]);
    });

    test("its others wait until the warm-up is up", () => {
      const runs: [string, string, string, ContainerRunStatus, number?][] = [["r1", "p1", "a", "running", 6_000], ["r2", "p1", "a", "not-run"]];

      expect(schedule({ concurrency: 3, cacheWarmupMs: 5_000 }, state(["ready"], runs, { now: 10_999 }))).toEqual([]);
      expect(schedule({ concurrency: 3, cacheWarmupMs: 5_000 }, state(["ready"], runs, { now: 11_000 }))).toEqual(["start r2"]);
    });

    test("or until the first finishes, if that's sooner", () => {
      expect(schedule({ concurrency: 3 }, state(["ready"], [["r1", "p1", "a", "completed", 9_000], ["r2", "p1", "a", "not-run"]]))).toEqual(["start r2"]);
    });
  });

  test("starts nothing while more post-run images than the cap wait to upload, but still builds", () => {
    const given = state(["not-built", "ready"], [["r1", "p1", "b", "not-run"]], { uploadBacklog: 5 });

    expect(schedule({ concurrency: 1, uploadBacklogCap: 4 }, given)).toEqual(["build a"]);
  });
});
