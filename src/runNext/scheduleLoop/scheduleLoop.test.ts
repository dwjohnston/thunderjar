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
import { type AnySchedulerDeclaration, type BuiltInSchedulerState, declareScheduler } from "../../api/scheduler.ts";
import { FakeClock } from "../../services/Clock/FakeClock.ts";
import type { PlannedRun, RunRecord } from "../types.ts";
import { type ContainerRunDone, scheduleLoop, type ScheduleLoopWork } from "./scheduleLoop.ts";

const plannedRun = (runId: string, permutationHash = runId): PlannedRun => ({
  runId,
  permutationHash,
  permutation: 1,
  iteration: 1,
  container: `container-${runId}`,
  postrunImage: `postrun-${runId}`,
});

/** What a finished container run leaves: a post-run image to push, or one with no image store to push to, and a measurement run. */
type Leaves = { postrun?: "push" | "local"; measure?: boolean };

/**
 * Work whose builds, container runs, pushes and measurement runs a test finishes by hand. `log`
 * lists what was started, e.g. `build a`, `start r1`, `push r1` or `measure r1`, and `finishBuild`,
 * `failBuild`, `commit`, `finishRun`, `finishPush` and `finishMeasuring` move one on.
 */
function manualWork(images: string[], runs: { runId: string; image: string; permutationHash?: string }[]) {
  const log: string[] = [];
  const builds = new Map<string, PromiseWithResolvers<void>>();
  const started = new Map<string, { done: PromiseWithResolvers<ContainerRunDone>; committing(): void }>();
  const pushes = new Map<string, PromiseWithResolvers<boolean>>();
  const measuring = new Map<string, PromiseWithResolvers<RunRecord>>();
  const work: ScheduleLoopWork = {
    prerunImages: images.map((id) => ({ id, image: `image-${id}` })),
    containerRuns: runs.map(({ runId, image, permutationHash }) => ({ run: plannedRun(runId, permutationHash), prerunImageId: image })),
    buildImage: (id) => {
      log.push(`build ${id}`);
      const build = Promise.withResolvers<void>();
      builds.set(id, build);
      return build.promise;
    },
    startContainerRun: (run, progress) => {
      log.push(`start ${run.runId}`);
      const done = Promise.withResolvers<ContainerRunDone>();
      started.set(run.runId, { done, committing: progress.committing });
      return done.promise;
    },
    abandonContainerRun: async (run) => {
      log.push(`abandon ${run.runId}`);
      return { runId: run.runId, outcome: "abandoned", startedAt: 0, finishedAt: 0 };
    },
    permutations: [],
  };
  const record = (runId: string, outcome: RunRecord["outcome"], error?: string): RunRecord => ({ runId, outcome, startedAt: 0, finishedAt: 0, ...(error !== undefined && { error }) });
  return {
    work,
    log,
    finishBuild: (id: string) => builds.get(id)?.resolve(),
    failBuild: (id: string, error: Error) => builds.get(id)?.reject(error),
    commit: (runId: string) => started.get(runId)?.committing(),
    finishRun: (runId: string, outcome: RunRecord["outcome"] = "completed", leaves: Leaves = {}) =>
      started.get(runId)?.done.resolve({
        record: record(runId, outcome),
        ...(leaves.postrun !== undefined && {
          postrunImage: {
            image: `postrun-${runId}`,
            ...(leaves.postrun === "push" && {
              push: {
                start: () => {
                  log.push(`push ${runId}`);
                  const push = Promise.withResolvers<boolean>();
                  pushes.set(runId, push);
                  return push.promise;
                },
                abandon: () => log.push(`abandon push ${runId}`),
              },
            }),
          },
        }),
        ...(leaves.measure === true && {
          measurement: {
            start: () => {
              log.push(`measure ${runId}`);
              const measured = Promise.withResolvers<RunRecord>();
              measuring.set(runId, measured);
              return measured.promise;
            },
            abandon: async () => {
              log.push(`abandon measuring ${runId}`);
              return record(runId, outcome, "not measured");
            },
          },
        }),
      }),
    finishPush: (runId: string, pushed = true) => pushes.get(runId)?.resolve(pushed),
    finishMeasuring: (runId: string, error?: string) => measuring.get(runId)?.resolve(record(runId, "completed", error ?? undefined)),
    measuredRecord: (runId: string) => record(runId, "completed"),
  };
}

/** Builds every image it can, starts every container run whose image is ready, and pushes and measures all it can. */
const greedy = declareScheduler({
  schedule: (state, actions) => [
    ...state.postrunImages.filter((image) => image.status === "ready").map(actions.pushPostrunImage),
    ...state.measurementRuns.filter((run) => run.status === "ready").map(actions.startMeasurementRun),
    ...state.prerunImages.filter((image) => image.status === "not-built").map(actions.buildImage),
    ...state.containerRuns
      .filter((run) => run.status === "not-run" && state.prerunImages.some((image) => image.id === run.prerunImageId && image.status === "ready"))
      .map(actions.startContainerRun),
  ],
});

/** A scheduler that records each state it's called with, then does what `then` does. */
function watching(then: AnySchedulerDeclaration = greedy) {
  const states: BuiltInSchedulerState[] = [];
  const scheduler: AnySchedulerDeclaration = {
    ...then,
    schedule: (state, actions) => {
      states.push(state);
      return then.schedule(state, actions);
    },
  };
  return { scheduler, states };
}

const loop = (scheduler: AnySchedulerDeclaration, work: ScheduleLoopWork, clock: FakeClock, stop = new AbortController().signal) =>
  scheduleLoop(scheduler, work, { clock, stop, defaultSleepMs: 1_000 });

describe(scheduleLoop, () => {
  test("starts a container run as soon as its own image is ready, and returns each run's record in plan order", async () => {
    const clock = new FakeClock();
    const { work, log, finishBuild, finishRun } = manualWork(["a", "b"], [{ runId: "r1", image: "b" }, { runId: "r2", image: "a" }]);
    const running = loop(greedy, work, clock);
    await clock.advance(0);
    expect(log).toEqual(["build a", "build b"]);

    finishBuild("b");
    await clock.advance(0);
    expect(log).toEqual(["build a", "build b", "start r1"]);

    finishBuild("a");
    await clock.advance(0);
    finishRun("r2");
    finishRun("r1", "crashed");

    const { records } = await running;
    expect(records.map(({ runId, outcome }) => [runId, outcome])).toEqual([["r1", "crashed"], ["r2", "completed"]]);
  });

  test("with no container runs, it still waits for every image to be ready or failed", async () => {
    const clock = new FakeClock();
    const { work, log, finishBuild } = manualWork(["a", "b"], []);
    let ended = false;
    const running = loop(greedy, work, clock).then((result) => {
      ended = true;
      return result;
    });
    await clock.advance(0);
    expect(log).toEqual(["build a", "build b"]);

    finishBuild("a");
    await clock.advance(0);
    expect(ended).toBe(false);

    finishBuild("b");
    expect(await running).toEqual({ records: [], pushFailures: [], imageFailures: [] });
  });

  test("gives schedule each image's and container run's status as it changes", async () => {
    const clock = new FakeClock(100);
    const { scheduler, states } = watching();
    const { work, finishBuild, finishRun } = manualWork(["a"], [{ runId: "r1", image: "a" }]);
    const running = loop(scheduler, work, clock);
    await clock.advance(0);
    finishBuild("a");
    await clock.advance(1_000); // the default sleep
    finishRun("r1");
    await running;

    expect(states.map((state) => [state.prerunImages[0]?.status, state.containerRuns[0]?.status])).toEqual([
      ["not-built", "not-run"],
      ["ready", "not-run"],
      ["ready", "running"],
    ]);
    expect(states[0]).toMatchObject({
      now: 100,
      extraActionsInProgress: [],
      prerunImages: [{ id: "a", image: "image-a" }],
      postrunImages: [],
      measurementRuns: [],
      permutations: [],
    });
    expect(states[2]).toMatchObject({ now: 1_100, containerRuns: [{ runId: "r1", prerunImageId: "a", iteration: 1, startedAt: 100 }] });
  });

  test("a container run goes running → committing → its outcome, then its post-run image and measurement run are listed, pushed and measured", async () => {
    const clock = new FakeClock();
    const { scheduler, states } = watching();
    const { work, log, finishBuild, commit, finishRun, finishPush, finishMeasuring } = manualWork(["a"], [{ runId: "r1", image: "a" }]);
    const running = loop(scheduler, work, clock);
    await clock.advance(0);
    finishBuild("a");
    await clock.advance(1_000); // a sleep, so schedule sees it running
    commit("r1");
    await clock.advance(0);
    finishRun("r1", "completed", { postrun: "push", measure: true });
    await clock.advance(1_000); // and sees them pushing and measuring
    finishPush("r1");
    finishMeasuring("r1");
    const { records, pushFailures } = await running;

    const seen = states.map(({ containerRuns, postrunImages, measurementRuns }) => [containerRuns[0]?.status, postrunImages[0]?.status, measurementRuns[0]?.status]);
    expect(seen).toEqual([
      ["not-run", undefined, undefined],
      ["not-run", undefined, undefined],
      ["running", undefined, undefined],
      ["committing", undefined, undefined],
      ["completed", "ready", "ready"],
      ["completed", "pushing", "measuring"],
    ]);
    expect(log).toEqual(["build a", "start r1", "push r1", "measure r1"]);
    expect(records).toEqual([{ runId: "r1", outcome: "completed", startedAt: 0, finishedAt: 0 }]);
    expect(pushFailures).toEqual([]);
  });

  test("an agent that times out keeps its outcome, and a local post-run image needs nothing more", async () => {
    const clock = new FakeClock();
    const { scheduler, states } = watching();
    const { work, finishBuild, finishRun } = manualWork(["a"], [{ runId: "r1", image: "a" }]);
    const running = loop(scheduler, work, clock);
    await clock.advance(0);
    finishBuild("a");
    await clock.advance(0);
    finishRun("r1", "timedOut", { postrun: "local" });
    const { records } = await running;

    // A local image needs nothing more, so the loop ends without calling schedule again.
    expect(states.at(-1)?.postrunImages).toEqual([]);
    expect(records[0]?.outcome).toBe("timedOut");
  });

  test("a measurement run's record replaces its container run's, and a failed push comes back", async () => {
    const clock = new FakeClock();
    const { work, finishBuild, finishRun, finishPush, finishMeasuring } = manualWork(["a"], [{ runId: "r1", image: "a" }]);
    const running = loop(greedy, work, clock);
    await clock.advance(0);
    finishBuild("a");
    await clock.advance(0);
    finishRun("r1", "completed", { postrun: "push", measure: true });
    await clock.advance(0);
    finishPush("r1", false);
    finishMeasuring("r1", "Measuring it failed: boom");
    const { records, pushFailures } = await running;

    expect(records[0]?.error).toBe("Measuring it failed: boom");
    expect(pushFailures).toEqual(["r1"]);
  });

  test("an image's pulling or pushing is shown as it happens", async () => {
    const clock = new FakeClock();
    const { scheduler, states } = watching();
    const statuses: ((status: "building" | "pulling" | "pushing") => void)[] = [];
    const build = Promise.withResolvers<void>();
    const { work } = manualWork(["a"], [{ runId: "r1", image: "a" }]);
    work.buildImage = (_id, progress) => {
      statuses.push(progress);
      return build.promise;
    };
    const running = loop(scheduler, work, clock).catch((error: unknown) => error);
    await clock.advance(0);
    statuses[0]?.("pushing");
    await clock.advance(0);
    build.reject(new Error("no"));
    await running;

    expect(states.map((state) => state.prerunImages[0]?.status)).toEqual(["not-built", "pushing"]);
  });

  test("gives schedule each permutation, as work describes it", async () => {
    const clock = new FakeClock();
    const { scheduler, states } = watching();
    const { work, finishBuild, finishRun } = manualWork(["a"], [{ runId: "r1", image: "a" }]);
    const permutation = {
      hash: "r1",
      harnessModel: "editor-2/model-x",
      harness: "editor-2",
      harnessVersion: "2.0.0",
      modelId: "model-x",
      apiKeys: ["EDITOR_KEY"],
      parameters: { baseImage: "b", codeState: "c", promptSet: "p", harnessModel: "editor-2/model-x", initialPrompt: "i" },
      task: "t",
    };
    const running = loop(scheduler, { ...work, permutations: [permutation] }, clock);
    await clock.advance(0);
    finishBuild("a");
    await clock.advance(0);
    finishRun("r1");
    await running;

    expect(states[0]?.permutations).toEqual([permutation]);
  });

  test("ignores an action it can't carry out: a second build of an image, or a start whose image isn't ready", async () => {
    const clock = new FakeClock();
    const pushy = declareScheduler({
      schedule: (state, actions) => [actions.buildImage({ id: "a" }), actions.buildImage({ id: "a" }), actions.startContainerRun({ runId: "r1" }), actions.sleep(1_000)],
    });
    const { work, log, finishBuild, finishRun } = manualWork(["a"], [{ runId: "r1", image: "a" }]);
    const running = loop(pushy, work, clock);
    await clock.advance(0);
    expect(log).toEqual(["build a"]);

    finishBuild("a");
    await clock.advance(0);
    finishRun("r1");
    await running;
    expect(log).toEqual(["build a", "start r1"]);
  });

  test("skips false, null and undefined in what schedule returns", async () => {
    const clock = new FakeClock();
    const scheduler = declareScheduler({
      schedule: (state, actions) => [false, null, undefined, ...greedy.schedule(state, actions)],
    });
    const { work, finishBuild, finishRun } = manualWork(["a"], [{ runId: "r1", image: "a" }]);
    const running = loop(scheduler, work, clock);
    await clock.advance(0);
    finishBuild("a");
    await clock.advance(0);
    finishRun("r1");

    expect((await running).records).toMatchObject([{ runId: "r1", outcome: "completed" }]);
  });

  describe("sleep", () => {
    /** Starts nothing until it has been called `calls` times, sleeping `sleeps` between. */
    function slow(calls: number, sleeps: number[] = []) {
      let called = 0;
      return declareScheduler({
        schedule: (state, actions) => {
          called++;
          return called < calls ? sleeps.map((ms) => actions.sleep(ms)) : greedy.schedule(state, actions);
        },
      });
    }

    test("without a sleep, schedule is called again after the default", async () => {
      const clock = new FakeClock();
      const { work, log } = manualWork(["a"], [{ runId: "r1", image: "a" }]);
      void loop(slow(2), work, clock);
      await clock.advance(999);
      expect(log).toEqual([]);

      await clock.advance(1);
      expect(log).toEqual(["build a"]);
    });

    test("a sleep replaces the default, and the shortest of several wins", async () => {
      const clock = new FakeClock();
      const { work, log } = manualWork(["a"], [{ runId: "r1", image: "a" }]);
      void loop(slow(2, [5_000, 300]), work, clock);
      await clock.advance(299);
      expect(log).toEqual([]);

      await clock.advance(1);
      expect(log).toEqual(["build a"]);
    });

    test("a change, e.g. a build finishing, calls schedule again before the sleep is up", async () => {
      const clock = new FakeClock();
      const { scheduler, states } = watching(
        declareScheduler({ schedule: (state, actions) => [...greedy.schedule(state, actions), actions.sleep(60_000)] }),
      );
      const { work, finishBuild } = manualWork(["a"], [{ runId: "r1", image: "a" }]);
      void loop(scheduler, work, clock);
      await clock.advance(0);
      expect(states).toHaveLength(1);

      finishBuild("a");
      await clock.advance(0);
      expect(states).toHaveLength(2);
    });
  });

  describe("extra state", () => {
    test("is read before schedule is first called, then again on its timer, which calls schedule", async () => {
      const clock = new FakeClock();
      let free = 8;
      const seen: number[] = [];
      const scheduler = declareScheduler({
        extraState: { freeGb: { every: 5_000, read: async () => free } },
        schedule: (state, actions) => {
          seen.push(state.freeGb);
          return [actions.sleep(60_000)];
        },
      });
      const { work } = manualWork(["a"], [{ runId: "r1", image: "a" }]);
      void loop(scheduler, work, clock);
      await clock.advance(0);
      expect(seen).toEqual([8]);

      free = 3;
      await clock.advance(5_000);
      expect(seen).toEqual([8, 3]);
    });

    test("a read that fails keeps the last value", async () => {
      const clock = new FakeClock();
      let reads = 0;
      const seen: unknown[] = [];
      const scheduler = declareScheduler({
        extraState: {
          count: {
            every: 1_000,
            read: async () => {
              reads++;
              if (reads === 2) throw new Error("unreachable");
              return reads;
            },
          },
        },
        schedule: (state, actions) => {
          seen.push(state.count);
          return [actions.sleep(60_000)];
        },
      });
      void loop(scheduler, manualWork(["a"], [{ runId: "r1", image: "a" }]).work, clock);
      await clock.advance(2_000);

      expect(seen).toEqual([1, 3]);
    });
  });

  describe("extra actions", () => {
    test("are run with their arguments, and shown in progress until they finish", async () => {
      const clock = new FakeClock();
      const sent: string[] = [];
      const sending = Promise.withResolvers<void>();
      const states: BuiltInSchedulerState[] = [];
      let asked = false;
      const scheduler = declareScheduler({
        extraActions: {
          notify: async (message: string) => {
            sent.push(message);
            await sending.promise;
          },
        },
        schedule: (state, actions) => {
          states.push(state);
          if (asked) return [actions.sleep(60_000)];
          asked = true;
          return [actions.notify("hello"), actions.sleep(60_000)];
        },
      });
      void loop(scheduler, manualWork(["a"], [{ runId: "r1", image: "a" }]).work, clock);
      await clock.advance(0);
      expect(sent).toEqual(["hello"]);

      await clock.advance(60_000);
      expect(states.at(-1)?.extraActionsInProgress).toEqual([{ name: "notify", args: ["hello"] }]);

      sending.resolve();
      await clock.advance(0);
      expect(states.at(-1)?.extraActionsInProgress).toEqual([]);
    });

    test("one that throws doesn't stop the execution", async () => {
      const clock = new FakeClock();
      let asked = false;
      const scheduler = declareScheduler({
        extraActions: {
          explode: async () => {
            throw new Error("boom");
          },
        },
        schedule: (state, actions) => {
          const first = !asked;
          asked = true;
          return [first && actions.explode(), ...greedy.schedule(state, actions)];
        },
      });
      const { work, finishBuild, finishRun } = manualWork(["a"], [{ runId: "r1", image: "a" }]);
      const running = loop(scheduler, work, clock);
      await clock.advance(0);
      finishBuild("a");
      await clock.advance(0);
      finishRun("r1");

      expect((await running).records).toMatchObject([{ outcome: "completed" }]);
    });
  });

  test("once stop aborts, measurement runs and pushes not yet started are abandoned too", async () => {
    const clock = new FakeClock();
    const stop = new AbortController();
    const holding = declareScheduler({
      // Starts container runs, but never pushes or measures.
      schedule: (state, actions) => [
        ...state.prerunImages.filter((image) => image.status === "not-built").map(actions.buildImage),
        ...state.containerRuns.filter((run) => run.status === "not-run" && state.prerunImages[0]?.status === "ready").map(actions.startContainerRun),
      ],
    });
    const { work, log, finishBuild, finishRun } = manualWork(["a"], [{ runId: "r1", image: "a" }]);
    const running = loop(holding, work, clock, stop.signal);
    await clock.advance(0);
    finishBuild("a");
    await clock.advance(0);
    finishRun("r1", "completed", { postrun: "push", measure: true });
    await clock.advance(0);
    stop.abort();
    const { records, pushFailures } = await running;

    expect(log).toEqual(["build a", "start r1", "abandon measuring r1", "abandon push r1"]);
    expect(records[0]?.error).toBe("not measured");
    expect(pushFailures).toEqual(["r1"]);
  });

  test("once stop aborts, nothing more starts, a container run in progress finishes, and the rest are abandoned in order", async () => {
    const clock = new FakeClock();
    const stop = new AbortController();
    const oneAtATime = declareScheduler({
      schedule: (state, actions) => {
        const running = state.containerRuns.some((run) => run.status === "running");
        const next = state.containerRuns.find((run) => run.status === "not-run");
        return [...state.prerunImages.filter((image) => image.status === "not-built").map(actions.buildImage), !running && next !== undefined && state.prerunImages[0]?.status === "ready" && actions.startContainerRun(next)];
      },
    });
    const { work, log, finishBuild, finishRun } = manualWork(["a"], [{ runId: "r1", image: "a" }, { runId: "r2", image: "a" }, { runId: "r3", image: "a" }]);
    const running = loop(oneAtATime, work, clock, stop.signal);
    await clock.advance(0);
    finishBuild("a");
    await clock.advance(0);
    stop.abort();
    finishRun("r1");

    const { records } = await running;
    expect(log).toEqual(["build a", "start r1", "abandon r2", "abandon r3"]);
    expect(records.map(({ outcome }) => outcome)).toEqual(["completed", "abandoned", "abandoned"]);
  });

  test("an image that fails abandons its own container runs, the rest still run, and its error comes back", async () => {
    const clock = new FakeClock();
    const { work, log, finishBuild, failBuild, finishRun } = manualWork(["a", "b"], [{ runId: "r1", image: "a" }, { runId: "r2", image: "b" }]);
    const running = loop(greedy, work, clock);
    await clock.advance(0);
    failBuild("a", new Error("no such base image"));
    finishBuild("b");
    await clock.advance(0);
    finishRun("r2");

    const { records, imageFailures } = await running;
    expect(log).toEqual(["build a", "build b", "start r2", "abandon r1"]);
    expect(records.map(({ outcome }) => outcome)).toEqual(["abandoned", "completed"]);
    expect(imageFailures.map(({ id, error }) => [id, (error as Error).message])).toEqual([["a", "no such base image"]]);
  });

  test("a schedule that throws stops the loop: what's running finishes, the rest are abandoned, and the error is thrown", async () => {
    const clock = new FakeClock();
    let calls = 0;
    const breaking = declareScheduler({
      schedule: (state, actions) => {
        if (++calls === 3) throw new Error("bad scheduler");
        return greedy.schedule(state, actions);
      },
    });
    const { work, log, finishBuild, finishRun } = manualWork(["a", "b"], [{ runId: "r1", image: "a" }, { runId: "r2", image: "b" }]);
    const running = loop(breaking, work, clock);
    await clock.advance(0);
    finishBuild("a");
    await clock.advance(0);
    finishBuild("b");
    await clock.advance(0);
    finishRun("r1");

    expect(running).rejects.toThrow("bad scheduler");
    await clock.advance(0);
    expect(log).toEqual(["build a", "build b", "start r1", "abandon r2"]);
  });

  test("a scheduler that starts nothing while nothing is in progress, for 10 minutes, has stalled: the rest are abandoned and it throws", async () => {
    const clock = new FakeClock();
    const idle = declareScheduler({ schedule: (_state, actions) => [actions.sleep(1_000)] });
    const { work, log } = manualWork(["a"], [{ runId: "r1", image: "a" }]);
    const failed = loop(idle, work, clock).catch((error: unknown) => error);
    await clock.advance(599_999);
    expect(log).toEqual([]);

    await clock.advance(1);
    expect(((await failed) as Error).message).toContain("stalled");
    expect(log).toEqual(["abandon r1"]);
  });
});
