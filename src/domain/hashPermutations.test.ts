import { describe, expect, test } from "bun:test";
import type { TestCaseDeclaration } from "./declarations.ts";
import { expandPermutations, type HashedPermutation } from "./config/permutations.ts";
import { declareBaseImage, declareCodeState, declareHarness, declareInitialPrompt, declarePromptSet } from "../export/declarations.ts";
import { writeModel, writePrompt, writeRunScript } from "../export/files.ts";
import { FakeFs } from "../services/Fs/FakeFs.ts";
import type { WalkedFile } from "../services/Fs/Fs.ts";
import { FakeProcess } from "../services/Process/FakeProcess.ts";
import { type FakeProjectDescription, fakeProject } from "../testing/fakeProject.ts";
import { hashPermutations, hostExec } from "./hashPermutations.ts";

const ONE: TestCaseDeclaration = {
  baseImage: ["node20"],
  codeState: ["baseline"],
  promptSet: ["snerk"],
  harnessModel: ["alpha/small"],
  task: "is-prime",
  initialPrompt: ["plain"],
  iterations: 1,
};

const TWO_PAIRS: TestCaseDeclaration = {
  ...ONE,
  promptSet: ["snerk", "glurk"],
  harnessModel: ["alpha/small", "beta/large"],
  initialPrompt: ["plain", "terse"],
};

/** Beta on both its models. */
const TWO_MODELS: TestCaseDeclaration = { ...ONE, harnessModel: ["beta/small", "beta/large"] };

const AXES = ["baseImage", "codeState", "promptSet", "harnessModel", "initialPrompt"] as const;

/** A harness that installs `name` at its version, and runs `command`. */
const harness = (name: string, { version = "1.0.0", command = `${name} run`, requiredEnv = [] as string[] } = {}) =>
  declareHarness({
    models: { small: [], large: [] },
    version,
    applyParameter: (_config, ctx) => [`RUN echo "install ${name}@${ctx.version}"`, writeModel(ctx.modelId), writeRunScript(command)].join("\n"),
    requiredEnv,
  });

/** A harness whose model `large` has an effort level to choose. */
const efforts = declareHarness({
  version: "1.0.0",
  models: { "fake/small": [], "fake/large": [{ effort: { values: ["low", "high"] } }] },
  applyParameter: (_config, ctx) => [`RUN echo "effort=${ctx.model?.effort ?? "none"}"`, writeModel(ctx.modelId), writeRunScript("efforts run")].join("\n"),
});

const prompt = (text: string, timeoutSeconds = 600) => declareInitialPrompt({ applyParameter: () => writePrompt(text), timeoutSeconds });

const promptSet = (instructions: string) => declarePromptSet({ applyParameter: () => `RUN echo "${instructions}" > /workspace/AGENTS.md` });

/** The parameters the test cases above name. A function, so each project gets its own declarations. */
const parameters = () => ({
  baseImages: { node20: declareBaseImage({ applyParameter: () => "FROM node:20-bookworm\nRUN npm install --global bun@1.3.14" }) } as Record<string, unknown>,
  codeStates: { baseline: declareCodeState({}) } as Record<string, unknown>,
  promptSets: { snerk: promptSet("Write small functions."), glurk: promptSet("Prefer one clear expression to a loop.") } as Record<string, unknown>,
  harnesses: { alpha: harness("alpha", { requiredEnv: ["ALPHA_KEY"] }), beta: harness("beta"), efforts } as Record<string, unknown>,
  prompts: { plain: prompt("Create a file isPrime.ts exporting a primality test."), terse: prompt("isPrime.ts: export a primality test.") } as Record<string, unknown>,
});

type Parameters_ = ReturnType<typeof parameters>;

/**
 * The services `hashPermutations` takes, over a project with the parameters above, after `change`
 * has changed them. `rest` adds files, or puts the project in another folder.
 */
function projectWith(change: (parameters: Parameters_) => void = () => {}, rest: Pick<FakeProjectDescription, "files" | "dir" | "modules"> = {}) {
  const changed = parameters();
  change(changed);
  const { prompts, ...folders } = changed;
  const project = fakeProject({ ...folders, tasks: { "is-prime": { initialPrompts: prompts } }, ...rest });
  return { ...project, process: new FakeProcess() };
}

const hashed = (testCase: TestCaseDeclaration, project = projectWith()) => hashPermutations(project, project.root, testCase);

const hashes = async (testCase: TestCaseDeclaration, project = projectWith()) => (await hashed(testCase, project)).map((permutation) => permutation.hash);

/** Which of each permutation's hashes differ between `before` and `after`: its parameter hashes, its hash, and its image hash. */
const changes = (before: HashedPermutation[], after: HashedPermutation[]) =>
  before.map((permutation, i) => {
    const other = after[i] as HashedPermutation;
    return {
      parameters: AXES.filter((axis) => permutation.parameterHashes[axis] !== other.parameterHashes[axis]),
      hash: permutation.hash !== other.hash,
      image: permutation.imageHash !== other.imageHash,
    };
  });

const UNCHANGED = { parameters: [], hash: false, image: false };

/** `parameters[from]` under the name `to` instead. */
const rename = (parameters: Record<string, unknown>, from: string, to: string) => {
  parameters[to] = parameters[from];
  delete parameters[from];
};

describe(hashPermutations, () => {
  test("gives each permutation a full SHA-256 hash, a hash per parameter, its model ID, an image hash and its Dockerfile", async () => {
    const sha = expect.stringMatching(/^[0-9a-f]{64}$/);
    expect(await hashed(TWO_PAIRS)).toEqual(
      expandPermutations(TWO_PAIRS).map((permutation) => ({
        ...permutation,
        hash: sha,
        parameterHashes: { baseImage: sha, codeState: sha, promptSet: sha, harnessModel: sha, initialPrompt: sha },
        modelId: permutation.harnessModel.startsWith("alpha") ? "small" : "large",
        imageHash: sha,
        dockerfile: expect.stringMatching(/^FROM node:20-bookworm\n/),
        resolved: {},
      })),
    );
  });

  test("each permutation's Dockerfile is its parameters' fragments: the harness's writes its model and run script, the initial prompt's its prompt", async () => {
    const dockerfiles = (await hashed(TWO_PAIRS)).map((permutation) => permutation.dockerfile);

    expect(dockerfiles[0]).toBe(
      [
        "FROM node:20-bookworm",
        "RUN npm install --global bun@1.3.14",
        "WORKDIR /workspace",
        'RUN echo "Write small functions." > /workspace/AGENTS.md',
        "RUN if git -C /workspace rev-parse --git-dir >/dev/null 2>&1; then git -C /workspace update-ref refs/thunderjar/start HEAD; fi",
        'RUN echo "install alpha@1.0.0"',
        writeModel("small"),
        writeRunScript("alpha run"),
        writePrompt("Create a file isPrime.ts exporting a primality test."),
        "",
      ].join("\n"),
    );
    expect(new Set(dockerfiles).size).toBe(8);
  });

  test("permutations sharing a parameter share its parameter hash", async () => {
    const [snerkAlphaPlain, snerkAlphaTerse, , , glurkAlphaPlain] = await hashed(TWO_PAIRS);

    expect(snerkAlphaPlain?.parameterHashes.promptSet).toBe(snerkAlphaTerse?.parameterHashes.promptSet as string);
    expect(snerkAlphaPlain?.parameterHashes.promptSet).not.toBe(glurkAlphaPlain?.parameterHashes.promptSet as string);
    expect(snerkAlphaPlain?.parameterHashes.harnessModel).toBe(glurkAlphaPlain?.parameterHashes.harnessModel as string);
  });

  test("is stable: the same declarations give the same hashes, wherever the project is", async () => {
    const original = await hashes(TWO_PAIRS);

    expect(await hashes(TWO_PAIRS)).toEqual(original);
    expect(await hashes(TWO_PAIRS, projectWith(undefined, { dir: "/somewhere/else" }))).toEqual(original);
  });

  test("a permutation's hash doesn't depend on the test case it's in", async () => {
    const [first] = await hashes(TWO_PAIRS);

    expect(await hashes(ONE)).toEqual([first as string]);
  });

  test("every permutation differing on any axis has its own hash", async () => {
    const all = await hashes({ ...TWO_PAIRS, harnessModel: [...TWO_PAIRS.harnessModel, "beta/small"] });

    expect(all).toHaveLength(2 * 3 * 2);
    expect(new Set(all).size).toBe(all.length);
  });

  test("two models of one harness share every parameter hash, but each bakes its own prerun image", async () => {
    const [small, large] = await hashed(TWO_MODELS);

    expect(small?.imageHash).not.toBe(large?.imageHash as string);
    expect(small?.dockerfile).toContain(writeModel("small"));
    expect(large?.dockerfile).toContain(writeModel("large"));
    expect(small?.parameterHashes).toEqual(large?.parameterHashes as HashedPermutation["parameterHashes"]);
    expect(small?.hash).not.toBe(large?.hash as string);
  });

  test("two initial prompts each write their own prompt, so build their own prerun image", async () => {
    const [plain, terse] = await hashed({ ...ONE, initialPrompt: ["plain", "terse"] });

    expect(plain?.imageHash).not.toBe(terse?.imageHash as string);
    expect(plain?.dockerfile).toContain("COPY <<'THUNDERJAR_EOF' /thunderjar/prompt.txt\n");
    expect(plain?.hash).not.toBe(terse?.hash as string);
  });

  test("renaming a parameter's folder or file keeps its parameter hash, but changes the permutation hash", async () => {
    const renamedProject = projectWith((p) => {
      rename(p.baseImages, "node20", "node20-renamed");
      rename(p.codeStates, "baseline", "baseline-renamed");
      rename(p.promptSets, "snerk", "snerk-renamed");
      rename(p.harnesses, "alpha", "alpha-renamed");
      rename(p.prompts, "plain", "plain-renamed");
    });

    const [renamed] = await hashed(
      { ...ONE, baseImage: ["node20-renamed"], codeState: ["baseline-renamed"], promptSet: ["snerk-renamed"], harnessModel: ["alpha-renamed/small"], initialPrompt: ["plain-renamed"] },
      renamedProject,
    );
    const [original] = await hashed(ONE);

    expect(renamed?.parameterHashes).toEqual(original?.parameterHashes as HashedPermutation["parameterHashes"]);
    expect(renamed?.imageHash).toBe(original?.imageHash as string);
    expect(renamed?.hash).not.toBe(original?.hash as string);
  });

  test.each([
    ["baseImage", (p: Parameters_) => rename(p.baseImages, "node20", "renamed"), { baseImage: ["renamed"] }],
    ["codeState", (p: Parameters_) => rename(p.codeStates, "baseline", "renamed"), { codeState: ["renamed"] }],
    ["promptSet", (p: Parameters_) => rename(p.promptSets, "snerk", "renamed"), { promptSet: ["renamed"] }],
    ["harnessModel", (p: Parameters_) => rename(p.harnesses, "alpha", "renamed"), { harnessModel: ["renamed/small"] }],
    ["initialPrompt", (p: Parameters_) => rename(p.prompts, "plain", "renamed"), { initialPrompt: ["renamed"] }],
  ] as const)("renaming only the %s changes the permutation hash", async (_axis, renaming, renamedAxis) => {
    const before = await hashed(ONE);
    const after = await hashed({ ...ONE, ...renamedAxis } as unknown as TestCaseDeclaration, projectWith(renaming));

    expect(changes(before, after)).toEqual([{ parameters: [], hash: true, image: false }]);
  });

  test("two parameters with the same output but different names give two permutation hashes", async () => {
    const project = projectWith((p) => (p.promptSets["snerk-copy"] = promptSet("Write small functions.")));

    const [snerk, copy] = await hashed({ ...ONE, promptSet: ["snerk", "snerk-copy"] }, project);

    expect(snerk?.parameterHashes).toEqual(copy?.parameterHashes as HashedPermutation["parameterHashes"]);
    expect(snerk?.imageHash).toBe(copy?.imageHash as string);
    expect(snerk?.hash).not.toBe(copy?.hash as string);
  });

  test("rejects two permutations with one hash", async () => {
    await expect(hashed({ ...ONE, promptSet: ["snerk", "snerk"] })).rejects.toThrow(/same permutation hash/);
  });

  test("a pair's model ID is in the permutation hash and the image, baked in, but not the harness's hash", async () => {
    const [small, large] = await hashed(TWO_MODELS);

    expect(small?.modelId).toBe("small");
    expect(large?.modelId).toBe("large");
    expect(changes([small as HashedPermutation], [large as HashedPermutation])).toEqual([{ parameters: [], hash: true, image: true }]);
  });

  test("a pair with a variant part gives its model ID alone", async () => {
    const [high] = await hashed({ ...ONE, harnessModel: ["efforts/fake/large/high"] });

    expect(high?.modelId).toBe("fake/large");
  });

  test("a harness's fragment gets the model's settings, with the variant the pair names, as ctx.model", async () => {
    const [high] = await hashed({ ...ONE, harnessModel: ["efforts/fake/large/high"] });

    expect(high?.dockerfile).toContain('RUN echo "effort=high"');
  });

  test("two variants of one model share every parameter hash, but each has its own permutation hash", async () => {
    const [low, high] = await hashed({ ...ONE, harnessModel: ["efforts/fake/large/low", "efforts/fake/large/high"] });

    expect(changes([low as HashedPermutation], [high as HashedPermutation])).toEqual([{ parameters: [], hash: true, image: true }]);
  });

  test("changing a harness's version changes its parameter hash and its image", async () => {
    const before = await hashed(TWO_MODELS);

    const after = await hashed(TWO_MODELS, projectWith((p) => (p.harnesses.beta = harness("beta", { version: "1.0.1" }))));

    expect(changes(before, after)).toEqual(before.map(() => ({ parameters: ["harnessModel"], hash: true, image: true })));
    expect(after[0]?.dockerfile).toContain('RUN echo "install beta@1.0.1"');
  });

  // A change to what each parameter of the first permutation outputs, on its own axis.
  test.each([
    ["baseImage", (p: Parameters_) => (p.baseImages.node20 = declareBaseImage({ applyParameter: () => "FROM node:20-bookworm\nRUN npm install --global bun@1.3.15" })), true],
    ["promptSet", (p: Parameters_) => (p.promptSets.snerk = promptSet("Write tiny functions.")), true],
    // Its run script: baked into the image.
    ["harnessModel", (p: Parameters_) => (p.harnesses.alpha = harness("alpha", { command: "alpha run --fast", requiredEnv: ["ALPHA_KEY"] })), true],
    ["harnessModel", (p: Parameters_) => (p.harnesses.alpha = harness("alpha", { requiredEnv: ["ALPHA_TOKEN"] })), false],
    ["initialPrompt", (p: Parameters_) => (p.prompts.plain = prompt("Create a file isPrime.ts exporting a primality test.", 601)), false],
  ] as const)("changing what a %s outputs changes only its parameter hash (%#)", async (axis, change, image) => {
    const before = await hashed(TWO_PAIRS);

    const after = await hashed(TWO_PAIRS, projectWith(change));

    changes(before, after).forEach((changed, i) => {
      const uses = before[i]?.[axis] === before[0]?.[axis];
      expect(changed).toEqual(uses ? { parameters: [axis], hash: true, image } : UNCHANGED);
    });
  });

  test("changing a code state's commit changes only the code state's hash", async () => {
    const cloning = (commit: string) => (p: Parameters_) =>
      (p.codeStates.baseline = declareCodeState({
        config: { repo: "https://github.com/acme/widgets.git", commit },
        applyParameter: (config) => `RUN git clone --quiet ${config.repo} /workspace \\\n  && git -C /workspace checkout --quiet --detach ${config.commit}`,
      }));
    const before = await hashed(TWO_PAIRS, projectWith(cloning("24dc11c26e2716a12cf33b82fec895a7f02b3e8a")));

    const after = await hashed(TWO_PAIRS, projectWith(cloning("0123456789abcdef0123456789abcdef01234567")));

    expect(changes(before, after)).toEqual(before.map(() => ({ parameters: ["codeState"], hash: true, image: true })));
  });

  test("a base image's runOptions change its hash, but not the image", async () => {
    const withOptions = projectWith(
      (p) => (p.baseImages.node20 = declareBaseImage({ runOptions: ["--cap-add", "SYS_ADMIN"], applyParameter: () => "FROM node:20-bookworm\nRUN npm install --global bun@1.3.14" })),
    );

    expect(changes(await hashed(ONE), await hashed(ONE, withOptions))).toEqual([{ parameters: ["baseImage"], hash: true, image: false }]);
  });

  test("a file beside a declaration, outside files/, changes no hash", async () => {
    const withFiles = projectWith(undefined, {
      files: { "parameters/promptSets/snerk/AGENTS.md": "# Snerk\n", "parameters/harnessModels/alpha/helpers.ts": "export const help = 1;\n" },
    });

    expect(await hashed(TWO_PAIRS, withFiles)).toEqual(await hashed(TWO_PAIRS));
  });

  test("changing a file in files/ changes only its parameter's hash, and the image's", async () => {
    const withAgents = (text: string) => projectWith(undefined, { files: { "parameters/promptSets/snerk/files/AGENTS.md": text } });
    const before = await hashed(TWO_PAIRS, withAgents("# Snerk\n"));

    const after = await hashed(TWO_PAIRS, withAgents("# Snerk, edited\n"));

    changes(before, after).forEach((changed, i) => {
      expect(changed).toEqual(before[i]?.promptSet === "snerk" ? { parameters: ["promptSet"], hash: true, image: true } : UNCHANGED);
    });
    expect(changes(await hashed(TWO_PAIRS), before)[0]).toEqual({ parameters: ["promptSet"], hash: true, image: true });
  });

  test("a file in files/ is hashed by its path within files/, at any depth, and its content", async () => {
    const withSkill = (path: string) => projectWith(undefined, { files: { [`parameters/promptSets/snerk/files/${path}`]: "# Review\n" } });

    const [nested] = await hashes(ONE, withSkill("skills/review/SKILL.md"));

    expect(await hashes(ONE, withSkill("skills/review/SKILL.md"))).toEqual([nested as string]);
    expect(await hashes(ONE, withSkill("skills/SKILL.md"))).not.toEqual([nested as string]);
  });

  test("a link to nothing in files/ is hashed by its path", async () => {
    /** A filesystem where the prompt set's files/ also holds a dangling link. */
    class WithDanglingLink extends FakeFs {
      override async walk(dir: string): Promise<WalkedFile[]> {
        return [...(await super.walk(dir)), { path: "GONE.md", dangling: true }];
      }
    }
    const plain = projectWith(undefined, { files: { "parameters/promptSets/snerk/files/AGENTS.md": "# Snerk\n" } });
    const linked = { ...plain, fs: new WithDanglingLink(plain.fs.files()) };

    expect(await hashes(ONE, linked)).not.toEqual(await hashes(ONE, plain));
  });

  test("the task's measurements are not part of any hash", async () => {
    const withMeasurement = projectWith(undefined, { files: { "parameters/tasks/is-prime/measurements/extra.ts": "export {};\n" } });

    expect(await hashes(TWO_PAIRS, withMeasurement)).toEqual(await hashes(TWO_PAIRS));
  });

  test("a declaration that can't be loaded is a config error naming its file, and nothing is resolved", async () => {
    const project = projectWith(undefined, { modules: { "parameters/promptSets/snerk/index.ts": new Error("Unexpected token") } });

    await expect(hashed(TWO_PAIRS, project)).rejects.toThrow(".thunderjar/parameters/promptSets/snerk/index.ts: could not be loaded: Unexpected token");
    expect(project.process.calls).toEqual([]);
  });

  test("a fragment that throws is a config error naming its file, once however many permutations use it", async () => {
    const throwing = (message: string) => () => {
      throw new Error(message);
    };
    const project = projectWith((p) => {
      p.promptSets.snerk = declarePromptSet({ applyParameter: throwing("no") });
      p.harnesses.beta = declareHarness({ models: { small: [], large: [] }, version: "1.0.0", applyParameter: throwing("no harness") });
    });

    await expect(hashed(TWO_PAIRS, project)).rejects.toThrow(
      [
        ".thunderjar/parameters/promptSets/snerk/index.ts: applyParameter: threw: no",
        ".thunderjar/parameters/harnessModels/beta/index.ts: applyParameter: threw: no harness",
      ].join("\n"),
    );
  });

  test("a harness whose fragment doesn't write the run script is a config error", async () => {
    const project = projectWith((p) => (p.harnesses.alpha = declareHarness({ models: { small: [] }, version: "1.0.0", applyParameter: () => 'RUN echo "installed"' })));

    await expect(hashed(ONE, project)).rejects.toThrow(".thunderjar/parameters/harnessModels/alpha/index.ts: applyParameter: must write the script that runs the agent");
  });
});

describe("hashPermutations, resolving", () => {
  const FOLLOW_MAIN: TestCaseDeclaration = { ...ONE, codeState: ["follow-main"] };
  const MAIN = "24dc11c26e2716a12cf33b82fec895a7f02b3e8a";
  const LATER = "0123456789abcdef0123456789abcdef01234567";
  const REPO = "https://github.com/acme/widgets.git";
  const LS_REMOTE = `git ls-remote --exit-code ${REPO} refs/heads/main`;

  /** The repository at the latest commit of its main branch, looked up each execution. */
  const followMain = declareCodeState({
    config: { repo: REPO, branch: "main" },
    resolve: async (config, ctx) => (await ctx.exec(`git ls-remote --exit-code ${config.repo} refs/heads/${config.branch}`)).split("\t")[0] as string,
    applyParameter: (config, ctx) => `RUN git clone --quiet ${config.repo} /workspace \\\n  && git -C /workspace checkout --quiet --detach ${ctx.resolved} \\\n  && git -C /workspace remote remove origin`,
  });

  /** A project with `follow-main`, where every command prints `stdout`. */
  const floating = (stdout: string, change: (parameters: Parameters_) => void = () => {}) => {
    const project = projectWith((p) => {
      p.codeStates["follow-main"] = followMain;
      change(p);
    });
    project.process.on(() => true, { stdout });
    return project;
  };

  test("passes what resolve returns to the fragment as ctx.resolved, and records it", async () => {
    const project = floating(`${MAIN}\trefs/heads/main\n`);

    const [permutation] = await hashed(FOLLOW_MAIN, project);

    expect(project.process.calls).toEqual([{ argv: ["sh", "-c", LS_REMOTE], cwd: "/project" }]);
    expect(permutation?.dockerfile).toContain(`\n  && git -C /workspace checkout --quiet --detach ${MAIN} \\\n`);
    expect(permutation?.resolved).toEqual({ codeState: MAIN });
  });

  test("ctx.exec runs in the root of the repository the project is in", async () => {
    const project = projectWith((p) => (p.codeStates["follow-main"] = followMain), { dir: "/monorepo/packages/shop" });
    project.process.on(() => true, { stdout: MAIN });
    await project.fs.write("/monorepo/.git/HEAD", "ref: refs/heads/main\n");

    await hashed(FOLLOW_MAIN, project);

    expect(project.process.calls).toEqual([{ argv: ["sh", "-c", LS_REMOTE], cwd: "/monorepo" }]);
  });

  test("a different commit changes the code state's hash, and nothing else", async () => {
    const before = await hashed(FOLLOW_MAIN, floating(MAIN));
    const after = await hashed(FOLLOW_MAIN, floating(LATER));

    expect(changes(before, after)).toEqual([{ parameters: ["codeState"], hash: true, image: true }]);
  });

  test("the same commit gives the same hashes", async () => {
    expect(await hashed(FOLLOW_MAIN, floating(MAIN))).toEqual(await hashed(FOLLOW_MAIN, floating(MAIN)));
  });

  test("a resolved value no fragment uses changes no hash", async () => {
    const stamped = (p: Parameters_) => (p.promptSets.stamped = declarePromptSet({ resolve: (_config, ctx) => ctx.exec("date"), applyParameter: () => "RUN echo stamped" }));
    const testCase = { ...ONE, promptSet: ["stamped"] };

    const monday = await hashed(testCase, floating("Monday\n", stamped));
    const tuesday = await hashed(testCase, floating("Tuesday\n", stamped));

    expect(monday[0]?.resolved).toEqual({ promptSet: "Monday" });
    expect(changes(monday, tuesday)).toEqual([UNCHANGED]);
  });

  test("a parameter that several permutations share is resolved once", async () => {
    const project = floating(MAIN);

    const permutations = await hashed({ ...FOLLOW_MAIN, harnessModel: ["alpha/small", "alpha/large"], iterations: 3 }, project);

    expect(permutations).toHaveLength(2);
    expect(permutations.map((permutation) => permutation.resolved)).toEqual([{ codeState: MAIN }, { codeState: MAIN }]);
    expect(project.process.calls).toHaveLength(1);
  });

  test("a resolve that throws, or a command that fails, is a config error naming its parameter", async () => {
    const unreachable = projectWith((p) => (p.codeStates["follow-main"] = followMain));
    unreachable.process.on(() => true, { exitCode: 2, stderr: "no such remote\n" });
    const unresolvable = projectWith(
      (p) =>
        (p.codeStates.unresolvable = declareCodeState({
          config: { branch: "no-such-branch" },
          resolve: (config) => {
            throw new Error(`no branch named ${config.branch}`);
          },
        })),
    );

    await expect(hashed(FOLLOW_MAIN, unreachable)).rejects.toThrow(`code state "follow-main": resolve threw: \`${LS_REMOTE}\` exited with 2: no such remote`);
    await expect(hashed({ ...ONE, codeState: ["unresolvable"] }, unresolvable)).rejects.toThrow('code state "unresolvable": resolve threw: no branch named no-such-branch');
  });

  test("a resolve that returns what JSON can't hold is a config error", async () => {
    const project = projectWith((p) => (p.promptSets.vague = declarePromptSet({ resolve: () => undefined as never })));

    await expect(hashed({ ...ONE, promptSet: ["vague"] }, project)).rejects.toThrow(
      'prompt set "vague": resolve must return a string, number, boolean or null, or a list or object of them, got undefined.',
    );
  });
});

describe(hostExec, () => {
  test("runs the command with sh in its folder, and gives its stdout, trimmed", async () => {
    const process = new FakeProcess().on(["sh", "-c", "pwd && printf '  a b  \\n\\n'"], { stdout: "/repo\n  a b  \n\n" });

    expect(await hostExec({ process }, "/repo")("pwd && printf '  a b  \\n\\n'")).toBe("/repo\n  a b");
    expect(process.calls).toEqual([{ argv: ["sh", "-c", "pwd && printf '  a b  \\n\\n'"], cwd: "/repo" }]);
  });

  test("throws on a non-zero exit, with its stderr", async () => {
    const process = new FakeProcess().on(() => true, { exitCode: 3, stderr: "oops\n" });

    await expect(hostExec({ process }, "/")("echo oops >&2; exit 3")).rejects.toThrow("`echo oops >&2; exit 3` exited with 3: oops");
  });
});
