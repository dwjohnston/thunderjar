import { describe, expect, test } from "bun:test";
import { declareHarness } from "../../export/declarations.ts";
import type { TestCaseDeclaration } from "../declarations.ts";
import { fakeProject } from "../../testing/fakeProject.ts";
import { ConfigError } from "./problems.ts";
import { checkRequiredEnv, envNamesProblem, requiredEnvOf, requiredEnvProblem } from "./requiredEnv.ts";

describe("requiredEnvProblem", () => {
  test("none declared, or a list of names, is fine", () => {
    expect(requiredEnvProblem(undefined)).toBeUndefined();
    expect(requiredEnvProblem([])).toBeUndefined();
    expect(requiredEnvProblem(["ANTHROPIC_API_KEY", "_private", "key2"])).toBeUndefined();
  });

  test("so is a oneOf of names, among them", () => {
    expect(requiredEnvProblem([{ oneOf: ["CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY"] }, "OTHER"])).toBeUndefined();
  });

  test("anything else says what's wrong with it", () => {
    expect(requiredEnvProblem("ANTHROPIC_API_KEY")).toBe('must be an array of environment variable names, got "ANTHROPIC_API_KEY"');
    expect(requiredEnvProblem(["2FA"])).toBe('"2FA" is not an environment variable name');
    expect(requiredEnvProblem(["OK", "NOT=OK", null])).toBe('"NOT=OK", null are not environment variable names');
    expect(requiredEnvProblem([{}])).toBe("{} is not an environment variable name");
  });

  test("a oneOf that's empty, or not all names, says so", () => {
    const message = ": oneOf must be a non-empty array of environment variable names";
    expect(requiredEnvProblem([{ oneOf: [] }])).toBe(`{"oneOf":[]}${message}`);
    expect(requiredEnvProblem([{ oneOf: "KEY" }])).toBe(`{"oneOf":"KEY"}${message}`);
    expect(requiredEnvProblem([{ oneOf: ["OK", "NOT OK"] }])).toBe(`{"oneOf":["OK","NOT OK"]}${message}`);
  });
});

describe("envNamesProblem", () => {
  test("takes names only, not a oneOf: a test case's secretEnv", () => {
    expect(envNamesProblem(["A", "B"])).toBeUndefined();
    expect(envNamesProblem([{ oneOf: ["A"] }])).toBe('{"oneOf":["A"]} is not an environment variable name');
  });
});

describe("requiredEnvOf", () => {
  const harness = declareHarness({
    version: "1.0.0",
    models: {},
    applyParameter: () => "",
    requiredEnv: ["OTHER", { oneOf: ["TOKEN", "KEY"] }],
  });

  test("of a oneOf, gives the first that's set, and only it", () => {
    expect(requiredEnvOf(harness, { OTHER: "o", TOKEN: "t", KEY: "k" })).toEqual(["OTHER", "TOKEN"]);
    expect(requiredEnvOf(harness, { OTHER: "o", KEY: "k" })).toEqual(["OTHER", "KEY"]);
  });

  test("an empty value counts as unset", () => {
    expect(requiredEnvOf(harness, { TOKEN: "", KEY: "k" })).toEqual(["OTHER", "KEY"]);
  });

  test("with none set, its first", () => {
    expect(requiredEnvOf(harness, {})).toEqual(["OTHER", "TOKEN"]);
  });
});

describe(checkRequiredEnv, () => {
  const harness = (requiredEnv: NonNullable<Parameters<typeof declareHarness>[0]["requiredEnv"]>) =>
    declareHarness({ version: "1.0.0", models: {}, applyParameter: () => "", requiredEnv });
  const project = fakeProject({
    harnesses: { keyed: harness(["API_KEY"]), either: harness([{ oneOf: ["TOKEN", "KEY"] }]), free: harness([]) },
  });
  const testCase = (harnessModel: string[], secretEnv?: string[]) => ({ harnessModel, secretEnv }) as TestCaseDeclaration;
  const check = (harnessModel: string[], variables: Record<string, string>, secretEnv?: string[]) =>
    checkRequiredEnv(project, project.root, testCase(harnessModel, secretEnv), variables);

  test("passes when each harness's variables, one of each oneOf, and the test case's secretEnv are set", async () => {
    await check(["keyed/small", "either/small", "free/small"], { API_KEY: "k", KEY: "k", NPM_TOKEN: "n" }, ["NPM_TOKEN"]);
  });

  test("a harness the test case doesn't name needs nothing", async () => {
    await check(["free/small"], {});
  });

  test("names each variable that isn't set, and who needs it, once per harness", async () => {
    await expect(check(["keyed/small", "keyed/large", "either/small"], {}, ["NPM_TOKEN"])).rejects.toThrow(
      new ConfigError(
        "keyed needs API_KEY, which is not set.",
        "either needs one of TOKEN or KEY, none of which is set.",
        "The test case needs NPM_TOKEN, in its secretEnv, which is not set.\nExport them in the shell that runs thunderjar.",
      ),
    );
  });

  test("an empty value counts as unset", async () => {
    await expect(check(["keyed/small"], { API_KEY: "" })).rejects.toThrow(
      new ConfigError("keyed needs API_KEY, which is not set.\nExport it in the shell that runs thunderjar."),
    );
  });

  test("a harness that can't be loaded is a config error naming its file", async () => {
    await expect(check(["gone/small"], {})).rejects.toThrow(
      new ConfigError(".thunderjar/parameters/harnessModels/gone/index.ts: is missing. Export `declareHarness(...)` from it as the default."),
    );
  });
});
