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

import { describe, expect, test } from "bun:test";
import { declareScheduler, pipelinedScheduler } from "../../api/scheduler.ts";
import { config, fakes } from "../testing/fixtures.ts";
import { runTestCase } from "./runTestCase.ts";

describe(runTestCase, () => {
  test("a dry run leaves the manifest in the state, and asks nothing of Docker or the run data store", async () => {
    const deps = fakes();
    deps.random.setUlids("01exec");

    expect(await runTestCase(config({ permutationCount: 2 }), deps, "dry-run")).toBeUndefined();

    const { run } = deps.state.get();
    expect(run).toMatchObject({ mode: "dry-run", runs: {}, images: {}, manifest: { executionId: "01exec", runs: [{ runId: "01exec-oooooooo-i1" }, { runId: "01exec-xxxxxxxx-i1" }] } });
    expect([...deps.hostDocker.calls, ...deps.runtimeDocker.calls]).toEqual([]);
    expect(await deps.runStore.listExecutions()).toEqual([]);
  });

  test("build-only makes the images ready, and runs and records nothing", async () => {
    const deps = fakes();

    expect(await runTestCase(config(), deps, "build-only")).toBeUndefined();

    expect(deps.state.get().run).toMatchObject({ mode: "build-only", runs: {}, images: { "thunderjar-prerun:i1000000": "ready" } });
    expect(deps.runtimeDocker.calls.some((call) => call.startsWith("run "))).toBe(false);
    expect(await deps.runStore.listExecutions()).toEqual([]);
  });

  test("build-only: a build that fails doesn't stop the others, and its error is thrown once they're done", async () => {
    const deps = fakes();
    deps.runtimeDocker.failNext("build", new Error("no such base image"));

    expect(runTestCase(config({ permutationCount: 2 }), deps, "build-only")).rejects.toThrow("no such base image");
    await deps.clock.advance(0);

    expect(deps.state.get().run.images).toEqual({ "thunderjar-prerun:i1000000": "failed", "thunderjar-prerun:i2000000": "ready" });
  });

  test("build-only: after Ctrl+C, the build in progress finishes, and the rest are skipped", async () => {
    const deps = fakes();
    const build = deps.runtimeDocker.build.bind(deps.runtimeDocker);
    deps.runtimeDocker.build = async (...args: Parameters<typeof deps.runtimeDocker.build>) => {
      deps.interrupts.press();
      return build(...args);
    };

    await runTestCase(config({ permutationCount: 2 }), deps, "build-only");

    expect(deps.runtimeDocker.calls.filter((call) => call.startsWith("build "))).toEqual(["build thunderjar-prerun:i1000000"]);
    expect(deps.state.get().run.images).toEqual({ "thunderjar-prerun:i1000000": "ready", "thunderjar-prerun:i2000000": "skipped" });
  });

  test("a full run builds, then runs, and returns each run's record", async () => {
    const deps = fakes();

    const records = await runTestCase(config({ concurrency: 2 }), deps);

    expect(records).toMatchObject([{ outcome: "completed" }]);
    expect(deps.state.get().run.manifest?.concurrency).toBe(2);
    expect(deps.state.get().run.mode).toBeUndefined();
    expect(await deps.runStore.listExecutions()).toMatchObject([{ status: "complete" }]);
  });

  test("an image that can't be built is thrown, nothing is run, and the execution is recorded failed", async () => {
    const deps = fakes();
    deps.runtimeDocker.failNext("build", new Error("no such base image"));

    expect(runTestCase(config(), deps)).rejects.toThrow("no such base image");
    await deps.clock.advance(0);

    expect(deps.runtimeDocker.calls.filter((call) => call.startsWith("run "))).toEqual([]);
    expect(await deps.runStore.listExecutions()).toMatchObject([{ status: "failed" }]);
  });

  describe("with the config's scheduler", () => {
    const scheduler = pipelinedScheduler({ concurrency: 2, cacheWarmupMs: 0 });

    test("builds and runs as the scheduler says, and records the execution complete", async () => {
      const deps = fakes();
      deps.random.setUlids("01exec");

      const records = await runTestCase(config({ permutationCount: 2, scheduler }), deps);

      expect(records?.map(({ runId, outcome }) => `${runId} ${outcome}`)).toEqual(["01exec-oooooooo-i1 completed", "01exec-xxxxxxxx-i1 completed"]);
      expect(deps.state.get().run.images).toEqual({ "thunderjar-prerun:i1000000": "ready", "thunderjar-prerun:i2000000": "ready" });
      expect(await deps.runStore.listExecutions()).toMatchObject([{ status: "complete" }]);
    });

    test("an image that can't be built abandons only its own container runs, the rest run, and its error is thrown", async () => {
      const deps = fakes();
      deps.random.setUlids("01exec");
      deps.runtimeDocker.failNext("build", new Error("no such base image"));

      const failed = runTestCase(config({ permutationCount: 2, scheduler }), deps).catch((error: unknown) => error);
      await deps.clock.advance(0);

      expect(((await failed) as Error).message).toBe("no such base image");
      expect(Object.fromEntries(Object.entries(deps.state.get().run.runs).map(([runId, { status }]) => [runId, status]))).toEqual({
        "01exec-oooooooo-i1": "abandoned",
        "01exec-xxxxxxxx-i1": "committed",
      });
      expect(await deps.runStore.listExecutions()).toMatchObject([{ status: "failed" }]);
    });

    test("gives the scheduler each permutation's harness, model and API keys", async () => {
      const deps = fakes();
      const seen: unknown[] = [];
      const watching = declareScheduler({
        schedule: (state, actions) => {
          seen.push(state.permutations);
          return scheduler.schedule(state, actions);
        },
      });
      const resolved = config({ permutationCount: 1, scheduler: watching });
      resolved.permutations[0]!.env.push("EDITOR_KEY");

      await runTestCase(resolved, deps);

      expect(seen[0]).toEqual([
        {
          hash: "o".repeat(64),
          harnessModel: "harness-1/model",
          harness: "harness-1",
          harnessVersion: "1.0.0",
          modelId: "model",
          apiKeys: ["EDITOR_KEY"],
          parameters: { baseImage: "node20", codeState: "baseline", promptSet: "none", harnessModel: "harness-1/model", initialPrompt: "plain" },
          task: "is-prime",
        },
      ]);
    });

    test("build-only still builds every image, and runs nothing", async () => {
      const deps = fakes();

      expect(await runTestCase(config({ permutationCount: 2, scheduler }), deps, "build-only")).toBeUndefined();

      expect(deps.state.get().run.images).toEqual({ "thunderjar-prerun:i1000000": "ready", "thunderjar-prerun:i2000000": "ready" });
      expect(deps.runtimeDocker.calls.some((call) => call.startsWith("run "))).toBe(false);
    });
  });

  test("traces each container run under its own span, and each image under its own, beneath the root span", async () => {
    const deps = fakes();

    await deps.tracer.span("run", { key: deps.tracer.root }, () => runTestCase(config({ permutationCount: 2, concurrency: 2 }), deps));

    const spans = (await deps.tracer.spans()).map(({ name, parent }) => ({ name, parent }));
    expect(spans).toContainEqual({ name: "inspect images", parent: "run" });
    expect(spans.filter(({ name }) => name === "prerun image")).toEqual([{ name: "prerun image", parent: "run" }, { name: "prerun image", parent: "run" }]);
    expect(spans.filter(({ name }) => name === "build")).toEqual([{ name: "build", parent: "prerun image" }, { name: "build", parent: "prerun image" }]);
    expect(spans.filter(({ name }) => name === "container run")).toEqual([{ name: "container run", parent: "run" }, { name: "container run", parent: "run" }]);
    for (const phase of ["agent", "collect", "commit", "record container run"]) {
      expect(spans.filter(({ name }) => name === phase)).toEqual([{ name: phase, parent: "container run" }, { name: phase, parent: "container run" }]);
    }
    expect(spans).toContainEqual({ name: "record execution", parent: "run" });
  });

  test("names the execution and each container run on their spans", async () => {
    const deps = fakes();
    deps.random.setUlids("01exec");

    await deps.tracer.span("run", { key: deps.tracer.root }, () => runTestCase(config(), deps));

    const spans = await deps.tracer.spans();
    expect(spans.find(({ name }) => name === "run")?.attributes).toMatchObject({ "thunderjar.execution_id": "01exec" });
    expect(spans.find(({ name }) => name === "container run")?.attributes).toMatchObject({ "thunderjar.run_id": "01exec-oooooooo-i1", "thunderjar.outcome": "completed" });
  });
});
