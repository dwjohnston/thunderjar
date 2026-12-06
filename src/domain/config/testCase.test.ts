import { describe, expect, test } from "bun:test";
import { declareBaseImage, declareHarness, declareInitialPrompt, declareMeasurement, declarePromptSet, declareTestCase } from "../../export/declarations.ts";
import { instruments } from "../../instruments/instruments.ts";
import { type FakeProjectDescription, fakeProject, smallProject } from "../../testing/fakeProject.ts";
import type { Overrides } from "./overrides.ts";
import { ConfigError } from "./problems.ts";
import { loadTestCase } from "./testCase.ts";

const EXAMPLE = {
  baseImage: ["node20"],
  codeState: ["baseline"],
  promptSet: ["tidy"],
  harnessModel: ["fake-harness/small"],
  task: "is-prime",
  initialPrompt: ["plain"],
  iterations: 1,
};

/** Loads the test case `example` of the small project, with `changes` to the project. */
const load = (changes: FakeProjectDescription = {}, overrides?: Overrides) => {
  const project = fakeProject({ ...smallProject(), ...changes });
  return loadTestCase(project, instruments, project.root, "example", overrides);
};

/** The small project's `example`, with `fields` in place of its own. */
const example = (fields: Record<string, unknown>) => ({ testCases: { example: declareTestCase({ ...EXAMPLE, ...fields } as never) } });

describe(loadTestCase, () => {
  test("loads the default export of test-cases/<name>.ts", async () => {
    expect(await load()).toEqual(EXAMPLE);
  });

  test("fails for a test case with no file", async () => {
    const project = fakeProject(smallProject());

    await expect(loadTestCase(project, instruments, project.root, "missing")).rejects.toThrow(
      new ConfigError('No test case named "missing": expected .thunderjar/test-cases/missing.ts.'),
    );
  });

  test("fails, before loading anything, when a parameter folder declares nothing", async () => {
    const project = fakeProject({ ...smallProject(), promptSets: {}, codeStates: {} });

    await expect(loadTestCase(project, instruments, project.root, "example")).rejects.toThrow(
      new ConfigError(".thunderjar/parameters/codeStates/ has no code states", ".thunderjar/parameters/promptSets/ has no prompt sets"),
    );
    expect(project.moduleLoader.loaded).toEqual([]);
  });

  test("fails for a test case that isn't wrapped in declareTestCase", async () => {
    await expect(load({ testCases: { example: { ...EXAMPLE } } })).rejects.toThrow(
      new ConfigError(".thunderjar/test-cases/example.ts: default export is not wrapped in declareTestCase(...)."),
    );
  });

  test("names every field that isn't a non-empty list of names, and iterations that aren't a count", async () => {
    await expect(load(example({ baseImage: "node20", promptSet: [], iterations: 0 }))).rejects.toThrow(
      new ConfigError(
        '.thunderjar/test-cases/example.ts: baseImage: must be an array of names, got "node20"',
        ".thunderjar/test-cases/example.ts: promptSet: must name at least one value, got []",
        ".thunderjar/test-cases/example.ts: iterations: must be a positive integer, got 0",
      ),
    );
  });

  test("names each parameter the test case names that isn't declared", async () => {
    await expect(load(example({ codeState: ["baseline", "refactored"], task: "fizz-buzz", harnessModel: ["other-harness/small"] }))).rejects.toThrow(
      new ConfigError(
        '.thunderjar/test-cases/example.ts: codeState: "refactored" has no matching .thunderjar/parameters/codeStates/refactored/index.ts',
        '.thunderjar/test-cases/example.ts: task: "fizz-buzz" has no matching .thunderjar/parameters/tasks/fizz-buzz/',
        '.thunderjar/test-cases/example.ts: harnessModel: "other-harness/small" has no matching .thunderjar/parameters/harnessModels/other-harness/',
      ),
    );
  });

  test("an initial prompt of another task says whose it is", async () => {
    const prompt = declareInitialPrompt({ applyParameter: () => "", timeoutSeconds: 60 });
    const tasks = { ...smallProject().tasks, "fizz-buzz": { initialPrompts: { loud: prompt } } };

    await expect(load({ tasks, ...example({ initialPrompt: ["loud", "nowhere"] }) })).rejects.toThrow(
      new ConfigError(
        '.thunderjar/test-cases/example.ts: initialPrompt: "loud" belongs to task "fizz-buzz", not "is-prime"',
        '.thunderjar/test-cases/example.ts: initialPrompt: "nowhere" has no matching .thunderjar/parameters/tasks/is-prime/initial-prompts/nowhere.ts',
      ),
    );
  });

  test("a pair must name one of its harness's models, in the form <harness>/<model ID>", async () => {
    const loading = load(example({ harnessModel: ["fake-harness", "fake-harness/huge"] }));

    await expect(loading).rejects.toThrow('.thunderjar/test-cases/example.ts: harnessModel: "fake-harness" is not of the form <harness>/<model ID>');
    await expect(loading).rejects.toThrow(/harnessModel: .*huge/);
  });

  test("checks the declarations the test case names: a harness's fields, a base image's runOptions, a prompt's timeout", async () => {
    const loading = load({
      baseImages: { node20: declareBaseImage({ applyParameter: () => "FROM node:20", runOptions: "--privileged" as never }) },
      harnesses: { "fake-harness": declareHarness({ models: { small: [] }, version: "", applyParameter: "RUN true" as never, requiredEnv: ["2FA"] }) },
      tasks: { "is-prime": { initialPrompts: { plain: declareInitialPrompt({ applyParameter: () => "", timeoutSeconds: 0 }) } } },
    });

    const problems = await loading.then(
      () => [],
      (error: ConfigError) => error.problems.map((problem) => problem.split(": ").slice(0, 2).join(": ")),
    );
    expect(problems).toEqual([
      ".thunderjar/parameters/baseImages/node20/index.ts: runOptions",
      ".thunderjar/parameters/tasks/is-prime/initial-prompts/plain.ts: timeoutSeconds",
      ".thunderjar/parameters/harnessModels/fake-harness/index.ts: version",
      ".thunderjar/parameters/harnessModels/fake-harness/index.ts: applyParameter",
      ".thunderjar/parameters/harnessModels/fake-harness/index.ts: requiredEnv",
    ]);
  });

  test("a declaration that fails to load is named, with why", async () => {
    await expect(load({ modules: { "parameters/promptSets/tidy/index.ts": new Error("Unexpected token") } })).rejects.toThrow(
      new ConfigError(".thunderjar/parameters/promptSets/tidy/index.ts: could not be loaded: Unexpected token"),
    );
  });

  test("checks the task's measurements", async () => {
    const broken = declareMeasurement({ instrument: "grep", config: { glob: "*.ts", pattern: "(" }, metrics: { count: { stat: "mean" } } });
    const tasks = { "is-prime": { ...smallProject().tasks["is-prime"], measurements: { broken } } };

    await expect(load({ tasks })).rejects.toThrow(/^\.thunderjar\/parameters\/tasks\/is-prime\/measurements\/broken\.ts: config\.pattern: /);
  });

  test("a parameter no test case names is never loaded, so a broken one stops nothing", async () => {
    const project = fakeProject({ ...smallProject(), modules: { "parameters/promptSets/broken/index.ts": new Error("Unexpected token") } });

    expect(await loadTestCase(project, instruments, project.root, "example")).toEqual(EXAMPLE);
  });

  test("an override replaces the test case's own list, and is checked like it", async () => {
    const promptSets = { ...smallProject().promptSets, terse: declarePromptSet({}) };

    expect(await load({ promptSets }, { promptSet: ["terse"], iterations: 3 })).toEqual({ ...EXAMPLE, promptSet: ["terse"], iterations: 3 });
    await expect(load({ promptSets }, { promptSet: ["chatty"] })).rejects.toThrow(new ConfigError('Unknown prompt set "chatty". Known: terse, tidy.'));
  });
});
