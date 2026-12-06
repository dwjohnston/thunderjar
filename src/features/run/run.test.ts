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

// `thunderjar run`, from its parsed options to its exit code, on a project in memory. Docker and
// the run data store are fakes: a test reads what was asked of them, and what was recorded.
import { describe, expect, test } from "bun:test";
import { DockerBuildError, DockerUnavailableError } from "../../services/Docker/dockerCli.ts";
import { RunDataStoreError } from "../../services/RunDataStore/RunDataStore.ts";
import { run } from "./run.ts";
import { type FakeServices, leaves, replies, servicesFor, twoHarnessProject } from "./testing/project.ts";

const SHA = expect.stringMatching(/^[0-9a-f]{64}$/);

const manifestOf = (services: FakeServices) => services.state.get().run.manifest!;
const prerunImagesOf = (services: FakeServices) => manifestOf(services).permutations.map(({ prerunImage }) => prerunImage);
/** What the runtime's Docker was asked to do, of these kinds: e.g. `build`, `run`. */
const asked = (services: FakeServices, ...kinds: string[]) => services.runtimeDocker.calls.filter((call) => kinds.includes(call.split(" ")[0]!));
const executionsOf = (services: FakeServices) => [...services.runDataStore.executions.values()];

describe("run --dry-run", () => {
  test("lays out every permutation in plan's order, each with its own prerun image, and every iteration inside it", async () => {
    const services = servicesFor();

    expect(await run("matrix", { dryRun: true }, services)).toBe(0);

    const { permutations, runs } = manifestOf(services);
    const values = (layer: string) => permutations.map(({ parameters }) => parameters.find((parameter) => parameter.layer === layer)?.value);
    expect(values("promptSet")).toEqual(["tidy", "tidy", "loose", "loose"]);
    expect(values("harnessModel")).toEqual(["alpha/small", "beta/large", "alpha/small", "beta/large"]);
    expect(new Set(prerunImagesOf(services)).size).toBe(4);
    expect(runs.map(({ permutation, iteration }) => `${permutation}.${iteration}`)).toEqual(["1.1", "1.2", "2.1", "2.2", "3.1", "3.2", "4.1", "4.2"]);
    expect(services.displayer.errors).toEqual([]);
  });

  test("builds, runs and writes nothing", async () => {
    const services = servicesFor();
    const before = services.fs.files();

    await run("matrix", { dryRun: true }, services);

    expect(services.fs.files()).toEqual(before);
    expect(services.hostDocker.calls).toEqual([]);
    expect(services.runtimeDocker.calls).toEqual([]);
    expect(executionsOf(services)).toEqual([]);
  });

  test("an image prefix starts every image and container name", async () => {
    const services = servicesFor();

    expect(await run("example", { dryRun: true, imagePrefix: "throwaway" }, services)).toBe(0);

    const [permutation] = manifestOf(services).permutations;
    expect(permutation?.prerunImage).toStartWith("throwaway-prerun:");
    expect(manifestOf(services).runs).toMatchObject([{ container: "throwaway-run-01exec-1-1", postrunImage: "throwaway-postrun:01exec-1-1" }]);
  });

  test("the manifest: each permutation with its parameters and prerun image, and each run with its postrun image", async () => {
    const services = servicesFor();

    expect(await run("example", { dryRun: true, json: true }, services)).toBe(0);

    expect(services.displayer.mode).toBe("json");
    const permutation = manifestOf(services).permutations[0]!;
    expect(services.state.get().run).toEqual({
      mode: "dry-run",
      runs: {},
      images: {},
      uploadBacklog: 0,
      manifest: {
        executionId: "01exec",
        testCaseName: "example",
        task: "is-prime",
        concurrency: 1,
        buildConcurrency: 1,
        imagePrefix: "thunderjar",
        imageStore: null,
        overrides: {},
        permutations: [
          {
            number: 1,
            hash: SHA,
            imageHash: SHA,
            parameters: [
              { layer: "baseImage", value: "node20", hash: SHA },
              { layer: "codeState", value: "baseline", hash: SHA },
              { layer: "promptSet", value: "tidy", hash: SHA },
              { layer: "harnessModel", value: "alpha/small", hash: SHA },
              { layer: "initialPrompt", value: "plain", hash: SHA },
            ],
            modelId: "small",
            harnessVersion: "1.0.0",
            prerunImage: `thunderjar-prerun:${permutation.imageHash.slice(0, 8)}`,
            env: ["ALPHA_KEY"],
            testCaseEnv: {},
            secretEnv: [],
            runOptions: [],
            timeoutSeconds: 600,
          },
        ],
        runs: [
          {
            runId: `01exec-${permutation.hash.slice(0, 8)}-i1`,
            permutationHash: permutation.hash,
            permutation: 1,
            iteration: 1,
            container: "thunderjar-run-01exec-1-1",
            postrunImage: "thunderjar-postrun:01exec-1-1",
          },
        ],
      },
    });
  });

  test("a test case's env is planned with its values, and its secretEnv by name", async () => {
    const services = servicesFor(twoHarnessProject(), { API_TOKEN: "secret-token-value" });

    expect(await run("with-env", { dryRun: true }, services)).toBe(0);

    expect(manifestOf(services).permutations).toMatchObject([{ env: [], testCaseEnv: { GREETING: "hello" }, secretEnv: ["API_TOKEN"] }]);
    expect(JSON.stringify(services.state.get().run)).not.toContain("secret-token-value");
  });

  test("with overrides: the overrides, and the permutations and runs they make", async () => {
    const services = servicesFor();

    expect(await run("example", { dryRun: true, promptSet: ["loose"], iterations: 2 }, services)).toBe(0);

    const { overrides, permutations, runs } = manifestOf(services);
    expect(overrides).toEqual({ promptSet: ["loose"], iterations: 2 });
    expect(permutations.map(({ parameters }) => parameters.find(({ layer }) => layer === "promptSet")?.value)).toEqual(["loose"]);
    expect(runs.map(({ permutation, iteration }) => [permutation, iteration])).toEqual([
      [1, 1],
      [1, 2],
    ]);
  });
});

describe("run, when the project is wrong", () => {
  test("an unknown test case is a configuration error", async () => {
    const services = servicesFor();

    expect(await run("missing", { dryRun: true }, services)).toBe(1);

    expect(services.displayer.errors).toEqual(['No test case named "missing": expected .thunderjar/test-cases/missing.ts.']);
    expect(services.state.get().run.manifest).toBeUndefined();
  });

  test("a variable a harness needs that is unset is a configuration error, and nothing is built", async () => {
    const services = servicesFor(twoHarnessProject(), {});

    expect(await run("example", {}, services)).toBe(1);

    expect(services.displayer.errors).toHaveLength(1);
    expect(services.displayer.errors[0]).toContain("ALPHA_KEY");
    expect(services.runtimeDocker.calls).toEqual([]);
  });

  test("--dry-run with --build-only is an error, and nothing is built", async () => {
    const services = servicesFor();

    expect(await run("two-harnesses", { dryRun: true, buildOnly: true }, services)).toBe(1);

    expect(services.displayer.errors).toEqual(["--dry-run and --build-only can't be used together."]);
    expect(services.runtimeDocker.calls).toEqual([]);
  });
});

describe("run", () => {
  test("builds the missing prerun images, runs each iteration in a container, and records it", async () => {
    const services = servicesFor();
    services.runtimeDocker.onRun("-1-1", replies("isPrime.ts is done."));
    services.runtimeDocker.onRun("-2-1", replies("I wrote isPrime.ts."));

    expect(await run("two-harnesses", {}, services)).toBe(0);

    expect(services.displayer.errors).toEqual([]);
    expect(services.io.stderr.text()).toBe("");
    const [image1, image2] = prerunImagesOf(services);
    // Each container ran from its prerun image, then was committed into its postrun image and removed.
    // Alpha's was given a variable, so its postrun image is searched for the value.
    expect(services.hostDocker.calls).toEqual([]);
    expect(asked(services, "imagesIn", "build", "run", "commit", "removeContainer")).toEqual([
      "imagesIn thunderjar-prerun",
      `build ${image1}`,
      `build ${image2}`,
      `run ${image1} thunderjar-run-01exec-1-1`,
      "commit thunderjar-run-01exec-1-1 thunderjar-postrun:01exec-1-1",
      "run thunderjar-postrun:01exec-1-1 thunderjar-run-01exec-1-1-secrets",
      "removeContainer thunderjar-run-01exec-1-1-secrets",
      "removeContainer thunderjar-run-01exec-1-1",
      `run ${image2} thunderjar-run-01exec-2-1`,
      "commit thunderjar-run-01exec-2-1 thunderjar-postrun:01exec-2-1",
      "removeContainer thunderjar-run-01exec-2-1",
    ]);
    expect([...services.runtimeDocker.images]).toEqual([image1!, image2!, "thunderjar-postrun:01exec-1-1", "thunderjar-postrun:01exec-2-1"]);

    expect(executionsOf(services)).toEqual([
      {
        executionId: "01exec",
        testCase: "two-harnesses",
        task: "is-prime",
        startedAt: expect.any(String),
        finishedAt: expect.any(String),
        status: "complete",
        matrix: { shape: [1, 1, 1, 2, 1], permutations: 2, iterations: 1 },
      },
    ]);
    const [alpha, beta] = await services.runDataStore.containerRunsOf("01exec");
    // The two differ only by harness model, and the same measurement took both runs' measures.
    expect(beta?.parameters.baseImage).toEqual(alpha!.parameters.baseImage);
    expect(beta?.parameters.harnessModel).not.toEqual(alpha!.parameters.harnessModel);
    expect(beta?.result.saysDone?.contentHash).toBe(alpha!.result.saysDone!.contentHash);
    expect(alpha).toMatchObject({
      executionId: "01exec",
      testCase: "two-harnesses",
      task: "is-prime",
      permutation: 1,
      permutationHash: SHA,
      iteration: 1,
      postrunImage: "thunderjar-postrun:01exec-1-1",
      parameters: {
        baseImage: { name: "node20", parameterHash: SHA },
        codeState: { name: "baseline", parameterHash: SHA },
        promptSet: { name: "tidy", parameterHash: SHA },
        harnessModel: { name: "alpha/small", parameterHash: SHA },
        initialPrompt: { name: "plain", parameterHash: SHA },
      },
      harnessModel: { harness: "alpha", version: "1.0.0", modelId: "small" },
      harnessEnv: ["ALPHA_KEY"],
      execution: { exitCode: 0, timedOut: false, timeoutSeconds: 600 },
      harnessResult: "isPrime.ts is done.\n",
      reply: { outcome: "collected", text: "isPrime.ts is done." },
      result: { saysDone: { instrument: "replyMatches", contentHash: SHA, outcome: { outcome: "measured", data: true } } },
    });
    expect(beta).toMatchObject({
      permutation: 2,
      harnessModel: { harness: "beta", modelId: "large" },
      reply: { outcome: "collected", text: "I wrote isPrime.ts." },
      result: { saysDone: { outcome: { outcome: "measured", data: false } } },
    });
    expect(beta?.harnessEnv ?? []).toEqual([]);
  });

  test("only a harness that needs a variable has its container given it, by name", async () => {
    const services = servicesFor();
    const given: Record<string, unknown> = {};
    for (const suffix of ["-1-1", "-2-1"]) {
      services.runtimeDocker.onRun(suffix, (context) => {
        given[suffix] = context.options.env;
        return replies("done")(context);
      });
    }

    await run("two-harnesses", {}, services);

    expect(given).toEqual({ "-1-1": ["ALPHA_KEY"], "-2-1": [] });
    // Its value is in no command, and in nothing recorded.
    expect(JSON.stringify([services.runtimeDocker.calls, await services.runDataStore.containerRunsOf("01exec")])).not.toContain("alpha-key-value");
  });

  test("says where it's recorded, and reuses a prerun image the runtime already has", async () => {
    const first = servicesFor();
    await run("example", { dryRun: true }, first);
    const [image] = prerunImagesOf(first);
    const services = servicesFor();
    services.runtimeDocker.images.add(image!);

    expect(await run("example", {}, services)).toBe(0);

    expect(asked(services, "build")).toEqual([]);
    expect(asked(services, "run")[0]).toBe(`run ${image} thunderjar-run-01exec-1-1`);
    expect(services.state.get().run).toMatchObject({ recordedIn: "/project/.thunderjar/.data/runs.sqlite", images: { [image!]: "ready" } });
    expect(executionsOf(services)).toMatchObject([{ status: "complete" }]);
  });

  test("the final state has each run by its ID, with its record as the run data store has it", async () => {
    const services = servicesFor();

    expect(await run("two-harnesses", { json: true }, services)).toBe(0);

    expect(services.displayer.mode).toBe("json");
    const state = services.state.get().run;
    expect(state).toMatchObject({ execution: { executionId: "01exec", testCase: "two-harnesses", status: "complete" }, uploadBacklog: 0 });
    expect(state.mode).toBeUndefined();
    expect(state.error).toBeUndefined();
    expect(Object.values(state.images)).toEqual(["ready", "ready"]);
    const ids = manifestOf(services).permutations.map(({ hash }) => `01exec-${hash.slice(0, 8)}-i1`);
    expect(Object.keys(state.runs)).toEqual(ids);
    const stored = await services.runDataStore.containerRunsOf("01exec");
    expect(stored).toHaveLength(2);
    Object.values(state.runs).forEach((containerRun, i) => {
      // Without an image store there's nowhere to upload to, so a run ends committed.
      expect(containerRun).toEqual({ status: "committed", startedAt: expect.any(Number), finishedAt: expect.any(Number), measuring: "measured", record: stored[i]! });
    });
  });

  test("with overrides, the execution records them", async () => {
    const services = servicesFor();

    expect(await run("example", { promptSet: ["loose"], iterations: 2 }, services)).toBe(0);

    expect(executionsOf(services)).toMatchObject([{ overrides: { promptSet: ["loose"], iterations: 2 } }]);
    expect(await services.runDataStore.containerRunsOf("01exec")).toHaveLength(2);
  });

  test("a harness exiting non-zero is recorded, unmeasured, and the rest still run, but the execution fails", async () => {
    const services = servicesFor();
    services.runtimeDocker.onRun("-1-1", leaves({ "/thunderjar/stderr.log": "Error: unknown model\n" }, 3));
    services.runtimeDocker.onRun("-2-1", replies("done"));

    expect(await run("two-harnesses", {}, services)).toBe(1);

    expect(services.displayer.errors).toEqual([]);
    expect(executionsOf(services)).toMatchObject([{ status: "failed" }]);
    const stored = await services.runDataStore.containerRunsOf("01exec");
    expect(stored.map(({ execution, harnessResult, harnessStderr }) => [execution.exitCode, harnessResult, harnessStderr])).toEqual([
      [3, null, "Error: unknown model\n"],
      [0, "done\n", null],
    ]);
    // It isn't measured: what a crashed harness left says nothing of the task.
    expect(stored.map(({ result }) => Object.keys(result))).toEqual([[], ["saysDone"]]);
    expect(Object.values(services.state.get().run.runs).map(({ status }) => status)).toEqual(["crashed", "committed"]);
    // A failed run is committed too, so what it left can be looked at.
    expect(services.runtimeDocker.images.has("thunderjar-postrun:01exec-1-1")).toBe(true);
  });

  test("a measure that can't be taken says why", async () => {
    const services = servicesFor();
    // Exits 0, and leaves no result file.
    services.runtimeDocker.onRun("-1-1", leaves({}));

    expect(await run("example", {}, services)).toBe(0);

    const [record] = await services.runDataStore.containerRunsOf("01exec");
    expect(record?.result.saysDone?.outcome).toEqual({ outcome: "skipped", reason: "no reply: the agent left no result file" });
  });

  test("a task without measurements has no measures, and starts no measurement container", async () => {
    const project = twoHarnessProject();
    const services = servicesFor({ ...project, tasks: { "is-prime": { ...project.tasks!["is-prime"], measurements: {} } } });

    expect(await run("example", {}, services)).toBe(0);

    expect((await services.runDataStore.containerRunsOf("01exec"))[0]?.result).toEqual({});
    expect(asked(services, "openShellSession")).toEqual([]);
  });

  test("a container run that leaves no run.json is crashed, with why, the rest still run, and the execution is recorded as failed", async () => {
    const services = servicesFor();
    services.runtimeDocker.onRun("-1-1", () => ({ files: {} }));

    expect(await run("two-harnesses", {}, services)).toBe(1);

    const [crashed, completed] = Object.values(services.state.get().run.runs);
    expect(crashed).toMatchObject({ status: "crashed", error: expect.any(String) });
    expect(completed).toMatchObject({ status: "committed" });
    expect(executionsOf(services)).toMatchObject([{ status: "failed", finishedAt: expect.any(String) }]);
    // Only the run that got as far as its record has one.
    expect((await services.runDataStore.containerRunsOf("01exec")).map(({ permutation, iteration }) => [permutation, iteration])).toEqual([[2, 1]]);
    expect(asked(services, "commit")).toEqual(["commit thunderjar-run-01exec-2-1 thunderjar-postrun:01exec-2-1"]);
  });

  test("a failed execution still ends in JSON mode, with exit code 1", async () => {
    const services = servicesFor();
    services.runtimeDocker.onRun("-1-1", leaves({}, 1));

    expect(await run("example", { json: true }, services)).toBe(1);

    expect(services.displayer.mode).toBe("json");
    expect(services.state.get().run.execution?.status).toBe("failed");
    expect(Object.values(services.state.get().run.runs).map(({ status }) => status)).toContain("crashed");
  });
});

describe("run, when something it needs fails", () => {
  test("Docker that can't be reached is an error, and nothing is run or recorded", async () => {
    const services = servicesFor();
    services.runtimeDocker.failNext("imagesIn", new DockerUnavailableError("Cannot connect to the Docker daemon."));

    expect(await run("example", {}, services)).toBe(1);

    expect(services.displayer.errors).toEqual(["Docker can't be reached, so nothing can be run: Cannot connect to the Docker daemon."]);
    expect(asked(services, "build", "run")).toEqual([]);
    expect(executionsOf(services)).toEqual([]);
  });

  test("a failed build is an error, its image is failed, and nothing is run or recorded", async () => {
    const services = servicesFor();
    services.runtimeDocker.failNext("build", new DockerBuildError("exit code: 1", "thunderjar-prerun:abc"));

    expect(await run("example", {}, services)).toBe(1);

    expect(services.displayer.errors).toEqual(["Building thunderjar-prerun:abc failed: exit code: 1"]);
    expect(Object.values(services.state.get().run.images)).toEqual(["failed"]);
    expect(asked(services, "run")).toEqual([]);
    expect(executionsOf(services)).toEqual([]);
  });

  test("a run data store that can't be used stops it before anything is built, and the error says so", async () => {
    const services = servicesFor();
    services.runDataStore.failure = new RunDataStoreError("Postgres at $THUNDERJAR_DB_URL", "connection refused");

    expect(await run("two-harnesses", {}, services)).toBe(1);

    expect(services.displayer.errors).toEqual([
      "Can't use the run data store, Postgres at $THUNDERJAR_DB_URL, so nothing was run: connection refused\nCheck it can be reached from here, or pass --data-dir to record in a local SQLite file instead.",
    ]);
    expect(services.runtimeDocker.calls).toEqual([]);
  });

  test("an error it doesn't know is thrown: it's a bug", async () => {
    const services = servicesFor();
    services.runtimeDocker.failNext("imagesIn", new TypeError("undefined is not a function"));

    expect(run("example", {}, services)).rejects.toThrow(TypeError);
  });
});

describe("run --build-only", () => {
  test("builds the missing prerun images, and runs and records nothing", async () => {
    const services = servicesFor();

    expect(await run("two-harnesses", { buildOnly: true }, services)).toBe(0);

    const [image1, image2] = prerunImagesOf(services);
    expect(services.runtimeDocker.calls).toEqual(["imagesIn thunderjar-prerun", `build ${image1}`, `build ${image2}`]);
    expect([...services.runtimeDocker.images]).toEqual([image1!, image2!]);
    expect(services.state.get().run).toMatchObject({ mode: "build-only", images: { [image1!]: "ready", [image2!]: "ready" }, runs: {} });
    expect(executionsOf(services)).toEqual([]);
  });

  test("again: the prerun images are there, so it only looks for them", async () => {
    const first = servicesFor();
    await run("two-harnesses", { buildOnly: true }, first);
    const services = servicesFor();
    for (const image of first.runtimeDocker.images) services.runtimeDocker.images.add(image);

    expect(await run("two-harnesses", { buildOnly: true }, services)).toBe(0);

    expect(services.runtimeDocker.calls).toEqual(["imagesIn thunderjar-prerun"]);
    expect(services.state.get().run.images).toEqual(first.state.get().run.images);
  });
});
