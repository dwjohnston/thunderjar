import { describe, expect, test } from "bun:test";
import { declareBaseImage, declareHarness, declareTestCase } from "../export/declarations.ts";
import { writeRunScript } from "../export/files.ts";
import { instruments } from "../instruments/instruments.ts";
import { FakeEnv } from "../services/Env/FakeEnv.ts";
import { FakeProcess } from "../services/Process/FakeProcess.ts";
import { type FakeProjectDescription, fakeProject, smallProject } from "../testing/fakeProject.ts";
import { loadTestCase } from "./config/testCase.ts";
import { NOT_REPORTED, planExecution } from "./planExecution.ts";

const EXECUTION_ID = "01aryz6s410000000000000000";

/** Plans the small project's `example`, with `fields` in place of its own, after `changes` to the project. */
async function plan(fields: Record<string, unknown> = {}, changes: FakeProjectDescription = {}, variables: Record<string, string> = {}) {
  const small = smallProject();
  const example = declareTestCase({ ...(small.testCases.example as object), ...fields } as never);
  const project = fakeProject({ ...small, ...changes, testCases: { example } });
  const deps = { ...project, process: new FakeProcess(), env: FakeEnv({ variables }) };
  return planExecution(deps, project.root, await loadTestCase(deps, instruments, project.root, "example"), EXECUTION_ID);
}

describe(planExecution, () => {
  test("every postrun image of an execution carries its ID, its permutation's number and its iteration's", async () => {
    const { executionId, permutations } = await plan({ harnessModel: ["fake-harness/small", "fake-harness/large"], iterations: 3 });

    expect(executionId).toBe(EXECUTION_ID);
    expect(permutations.map((p) => p.number)).toEqual([1, 2]);
    for (const { number, iterations } of permutations) {
      expect(iterations.map((i) => i.postrunImage)).toEqual([1, 2, 3].map((i) => `thunderjar-postrun:${EXECUTION_ID}-${number}-${i}`));
    }
  });

  test("each permutation has its prerun image, named for the start of its image hash, and what its declarations say of running it", async () => {
    const { permutations } = await plan();
    const [only] = permutations;

    expect(only?.prerunImage).toBe(`thunderjar-prerun:${only?.permutation.imageHash.slice(0, 8)}`);
    expect(only).toMatchObject({ env: [], testCaseEnv: {}, secretEnv: [], runOptions: [], timeoutSeconds: 600, version: "1.0.0", modelId: "small" });
    expect(only?.collectTokenCosts).toBe(NOT_REPORTED);
  });

  test("its harness's variables, of each oneOf the one that's set, its base image's runOptions, and the test case's env", async () => {
    const changes = {
      baseImages: { node20: declareBaseImage({ applyParameter: () => "FROM node:20-bookworm", runOptions: ["--cap-add", "SYS_ADMIN"] }) },
      harnesses: {
        "fake-harness": declareHarness({
          models: { small: [] },
          version: "2.0.0",
          applyParameter: () => writeRunScript("fake run"),
          requiredEnv: ["OTHER", { oneOf: ["TOKEN", "KEY"] }],
        }),
      },
    };

    const { permutations } = await plan({ env: { NODE_ENV: "test" }, secretEnv: ["NPM_TOKEN"] }, changes, { KEY: "k" });

    expect(permutations[0]).toMatchObject({
      env: ["OTHER", "KEY"],
      testCaseEnv: { NODE_ENV: "test" },
      secretEnv: ["NPM_TOKEN"],
      runOptions: ["--cap-add", "SYS_ADMIN"],
      version: "2.0.0",
    });
  });

  test("image names start with the prefix given", async () => {
    const small = smallProject();
    const project = fakeProject(small);
    const deps = { ...project, process: new FakeProcess(), env: FakeEnv() };

    const { permutations } = await planExecution(deps, project.root, await loadTestCase(deps, instruments, project.root, "example"), EXECUTION_ID, "ghcr.io/acme/images");

    expect(permutations[0]?.prerunImage).toStartWith("ghcr.io/acme/images");
    expect(permutations[0]?.iterations[0]?.postrunImage).toStartWith("ghcr.io/acme/images");
  });
});
