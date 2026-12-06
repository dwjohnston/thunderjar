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

// `remeasure` against real Docker: a postrun image is built here, with two files in its workspace,
// and a container run recorded of it is remeasured, in a new measurement container from that
// image. The project and the run data store are in memory. Skipped by `bun test`; run with
// `bun run test:docker`. The image and containers are named under a throwaway prefix, and removed
// afterwards.
import { $ } from "bun";
import { afterAll, describe, expect, test } from "bun:test";
import { declareMeasurement } from "../../export/declarations.ts";
import { createClockService } from "../../services/Clock/Clock.ts";
import { FakeDisplayer } from "../../services/Displayer/FakeDisplayer.ts";
import { createDockerService } from "../../services/Docker/Docker.ts";
import { createEnvService } from "../../services/Env/Env.ts";
import { createFsService } from "../../services/Fs/Fs.ts";
import { createHttpService } from "../../services/Http/Http.ts";
import { createProcessService } from "../../services/Process/Process.ts";
import { FakeRunDataStore } from "../../services/RunDataStore/FakeRunDataStore.ts";
import type { ContainerRunRecord, ExecutionRecord } from "../../services/RunDataStore/RunDataStore.ts";
import { fakeProject, smallProject } from "../../testing/fakeProject.ts";
import { pullImage } from "../../testing/pullImage.ts";
import { remeasure } from "./remeasure.ts";

const PREFIX = `tj-test-${crypto.randomUUID().slice(0, 8)}`;
const IMAGE = `${PREFIX}-postrun:remeasure`;
const EXECUTION = "01M3YGZ4G89AQH8YEY8EM0TWPQ";
const DOCKERFILE = ["FROM busybox", "WORKDIR /workspace", "RUN printf '// @ts-ignore\\nexport const isPrime = 1;\\n' > isPrime.ts && mkdir src && printf '// @ts-ignore\\n// @ts-ignore\\n' > src/other.ts"].join("\n");

const lines = (text: string) => text.split("\n").filter(Boolean);
const containers = async () => lines(await $`docker ps --all --format ${"{{.Names}}"} --filter ${`name=^${PREFIX}-`}`.text());

describe.skipIf(!Bun.env.THUNDERJAR_DOCKER_TESTS)("remeasure, against real Docker", () => {
  afterAll(async () => {
    const left = await containers();
    if (left.length > 0) await $`docker rm --force ${left}`.quiet();
    await $`docker image rm --force ${IMAGE}`.quiet().nothrow();
  });

  test("a run is measured again in a container from its postrun image, by the measurements as they are now, and the container removed", async () => {
    await pullImage("busybox");
    await $`docker build --quiet --tag ${IMAGE} - < ${new Response(DOCKERFILE)}`.quiet();
    const small = smallProject();
    const project = fakeProject({
      ...small,
      tasks: {
        "is-prime": {
          ...small.tasks["is-prime"],
          measurements: {
            tsIgnoreCount: declareMeasurement({ instrument: "grep", config: { glob: "**/*.ts", pattern: "@ts-ignore" }, metrics: { count: { stat: "mean" } } }),
            isPrimeTsExists: declareMeasurement({ instrument: "fileCreated", config: { glob: "isPrime.ts" }, metrics: { exists: { stat: "rate" } } }),
          },
        },
      },
    });
    const execution: ExecutionRecord = {
      executionId: EXECUTION,
      testCase: "example",
      task: "is-prime",
      startedAt: "2026-10-02T00:00:00.000Z",
      status: "complete",
      matrix: { shape: [1, 1, 1, 1, 1], permutations: 1, iterations: 1 },
    };
    const record = {
      executionId: EXECUTION,
      testCase: "example",
      task: "is-prime",
      permutation: 1,
      permutationHash: "1".repeat(64),
      iteration: 1,
      postrunImage: IMAGE,
      ranAt: "2026-10-02T00:00:00.000Z",
      harnessModel: { harness: "fake-harness", version: "1.0.0", modelId: "small" },
      execution: { startedAt: 1, finishedAt: 2, exitCode: 0 },
      harnessResult: "done",
      result: {},
    } as ContainerRunRecord;
    const [env, clock, fs, process] = [createEnvService(), createClockService(), createFsService(), createProcessService()];
    const runDataStore = new FakeRunDataStore({ executions: [execution], containerRuns: [record] });
    const displayer = new FakeDisplayer();

    const exitCode = await remeasure(
      EXECUTION,
      { imagePrefix: PREFIX },
      {
        fs: project.fs,
        moduleLoader: project.moduleLoader,
        env: { ...env, cwd: project.dir },
        runDataStore,
        runtimeDocker: createDockerService({ command: ["docker"], pull: "never" }, { env, clock, http: createHttpService(), fs, process }),
        displayer,
        clock,
      },
    );

    expect({ printed: displayer.printed, errors: displayer.errors, exitCode }).toEqual({ printed: ["remeasured 1 run"], errors: [], exitCode: 0 });
    const [after] = await runDataStore.containerRunsOf(EXECUTION);
    expect(after!.result.tsIgnoreCount!.outcome).toEqual({ outcome: "measured", data: 3 });
    expect(after!.result.isPrimeTsExists!.outcome).toEqual({ outcome: "measured", data: true });
    expect(after!.earlierResults).toEqual([{}]);
    const [scores] = await runDataStore.scoresOf(EXECUTION);
    expect(scores!.values.find((v) => v.measurement === "tsIgnoreCount")).toMatchObject({ outcome: "scored", value: 3 });
    // Its measurement container is gone.
    expect(await containers()).toEqual([]);
  });
});
