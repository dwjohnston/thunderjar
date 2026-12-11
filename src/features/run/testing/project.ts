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

// What `run`'s own tests start from: a project in memory with two harnesses, and every service as a fake.
import { declareHarness, declareMeasurement, declarePromptSet, declareTestCase } from "../../../export/declarations.ts";
import { writeModel, writeRunScript } from "../../../export/files.ts";
import type { FakeRun, FakeRunContext } from "../../../services/Docker/FakeDockerService.ts";
import type { FakeRunDataStore } from "../../../services/RunDataStore/FakeRunDataStore.ts";
import { fakeProject, type FakeProjectDescription, smallProject } from "../../../testing/fakeProject.ts";
import type { RunServices } from "../run.ts";
import { type Fakes, fakes } from "./fixtures.ts";

/** The variable the project's `alpha` harness needs: `run` stops without it. */
export const KEY = { ALPHA_KEY: "alpha-key-value" };

const harness = (requiredEnv: string[]) =>
  declareHarness({
    models: { small: [], large: [] },
    version: "1.0.0",
    requiredEnv,
    applyParameter: (_config, ctx) => [writeModel(ctx.modelId), writeRunScript("echo done > /thunderjar/result.json")].join("\n"),
    collectReply: (raw) => raw.trim(),
  });

const testCase = (parts: Partial<Parameters<typeof declareTestCase>[0]> = {}) =>
  declareTestCase({ baseImage: ["node20"], codeState: ["baseline"], promptSet: ["tidy"], harnessModel: ["alpha/small"], task: "is-prime", initialPrompt: ["plain"], iterations: 1, ...parts });

/**
 * `smallProject()`, with more to run:
 *
 * - Harnesses `alpha`, which needs ALPHA_KEY, and `beta`, which needs nothing. Each has the models `small` and `large`.
 * - Prompt sets `tidy` and `loose`.
 * - The task's one measurement, `saysDone`: whether the reply has "done" in it. It needs no container.
 * - Test cases:
 *   - `example`: alpha/small, one iteration.
 *   - `two-harnesses`: alpha/small and beta/large, one iteration each.
 *   - `matrix`: both prompt sets by both harnesses, two iterations each.
 *   - `with-env`: beta/large, with an `env` and a `secretEnv`.
 */
export function twoHarnessProject(): FakeProjectDescription {
  const small = smallProject();
  return {
    ...small,
    testCases: {
      example: testCase(),
      "two-harnesses": testCase({ harnessModel: ["alpha/small", "beta/large"] }),
      matrix: testCase({ promptSet: ["tidy", "loose"], harnessModel: ["alpha/small", "beta/large"], iterations: 2 }),
      "with-env": testCase({ harnessModel: ["beta/large"], env: { GREETING: "hello" }, secretEnv: ["API_TOKEN"] }),
    },
    promptSets: { ...small.promptSets, loose: declarePromptSet({ applyParameter: () => 'RUN echo "Anything goes." > /workspace/AGENTS.md' }) },
    harnesses: { alpha: harness(["ALPHA_KEY"]), beta: harness([]) },
    tasks: {
      "is-prime": {
        ...small.tasks["is-prime"],
        measurements: { saysDone: declareMeasurement({ instrument: "replyMatches", config: { pattern: "done" }, metrics: { matches: { stat: "rate" } } }) },
      },
    },
  };
}

/** Every fake, by the names `run` takes its services by, as well as the names the levels below know them by. */
export type FakeServices = Fakes & Pick<RunServices, "runSettings" | "runDataStoreLocation"> & { runDataStore: FakeRunDataStore };

/**
 * Fakes for running `description`'s project, with `variables` as the environment's: ALPHA_KEY by
 * default. The execution's ID is `01exec`.
 */
export function servicesFor(description: FakeProjectDescription = twoHarnessProject(), variables: Record<string, string> = KEY): FakeServices {
  const project = fakeProject(description);
  const all = fakes();
  all.random.setUlids("01exec");
  return { ...all, fs: project.fs, moduleLoader: project.moduleLoader, env: { cwd: project.dir, variables }, runSettings: all.settings, runDataStore: all.runStore, runDataStoreLocation: all.runStoreLocation };
}

/** A container run that exits with `exitCode`, leaving `files` beside its run.json: e.g. its result file. */
export const leaves =
  (files: Record<string, string>, exitCode = 0) =>
  ({ clock }: FakeRunContext): FakeRun => ({
    files: { "/thunderjar/run.json": JSON.stringify({ startedAt: clock.now() + 1e12, finishedAt: clock.now() + 1e12, exitCode }), ...files },
  });

/** A container run whose harness wrote `reply` as its result, and exited 0. */
export const replies = (reply: string) => leaves({ "/thunderjar/result.json": `${reply}\n` });
