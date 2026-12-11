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

// `init`, on an in-memory filesystem, with git scripted.
import { describe, expect, test } from "bun:test";
import { FakeDisplayer } from "../../services/Displayer/FakeDisplayer.ts";
import { FakeEnv } from "../../services/Env/FakeEnv.ts";
import { FakeFs } from "../../services/Fs/FakeFs.ts";
import { FakeProcess } from "../../services/Process/FakeProcess.ts";
import { init } from "./init.ts";

const DIR = "/project";
const ROOT = `${DIR}/.thunderjar`;
const P = "parameters";
const HARNESSES = ["claude-code-2.1.311", "copilot-1.0.105", "opencode-1.19.5"];
const MEASUREMENTS = `${P}/tasks/is-prime/measurements`;

/** What `init` scaffolds in any project, in the order it prints them, after the nested package.json. */
const SCAFFOLD = [
  "tsconfig.json",
  ".gitignore",
  "thunderjar.config.ts",
  "AGENTS.md",
  "test-cases/compare-models.ts",
  "test-cases/compare-harnesses.ts",
  `${P}/baseImages/node20/index.ts`,
  `${P}/codeStates/baseline/index.ts`,
  `${P}/promptSets/snerk/index.ts`,
  `${P}/promptSets/house-style/index.ts`,
  `${P}/promptSets/house-style/files/AGENTS.md`,
  ...HARNESSES.map((harness) => `${P}/harnessModels/${harness}/index.ts`),
  `${P}/tasks/is-prime/initial-prompts/plain.ts`,
  `${MEASUREMENTS}/isPrimeTsExists.ts`,
  `${MEASUREMENTS}/isPrimeTests.ts`,
  `${MEASUREMENTS}/isPrime.test.ts`,
  `${MEASUREMENTS}/isPrime.reference.ts`,
  `${MEASUREMENTS}/isPrimeShape.ts`,
  `${MEASUREMENTS}/tsIgnoreCount.ts`,
];

const createdLines = (paths: string[]) => ["Created .thunderjar/", ...paths.map((path) => `Created .thunderjar/${path}`)];

const NOT_A_REPOSITORY = { exitCode: 128, stderr: "fatal: not a git repository" };

/** git in a folder that isn't a repository. */
const noGit = () => new FakeProcess().on(({ argv }) => argv[0] === "git", NOT_A_REPOSITORY);

/** git in a repository at `commit`, with `origin` at `url`, or without one. */
const gitAt = (commit: string, url?: string) =>
  new FakeProcess()
    .on(["git", "rev-parse", "--verify", "--quiet", "HEAD"], { stdout: `${commit}\n` })
    .on(["git", "remote", "get-url", "origin"], url === undefined ? { exitCode: 2, stderr: "error: No such remote 'origin'" } : { stdout: `${url}\n` });

/** A project folder holding `files`, by path in it, and what `init` is given to work on it. */
function project(files: Record<string, string> = {}, process = noGit()) {
  const fs = new FakeFs(Object.fromEntries(Object.entries(files).map(([path, text]) => [`${DIR}/${path}`, text])));
  return { fs, process, env: FakeEnv({ cwd: DIR }), displayer: new FakeDisplayer() };
}

/** The paths under `.thunderjar/`, sorted. */
const scaffolded = (fs: FakeFs) =>
  Object.keys(fs.files())
    .filter((path) => path.startsWith(`${ROOT}/`))
    .map((path) => path.slice(ROOT.length + 1))
    .toSorted();

const read = (fs: FakeFs, path: string) => fs.readText(`${ROOT}/${path}`);

describe("init, in an empty project", () => {
  test("scaffolds .thunderjar/, with a nested package.json and its node_modules ignored", async () => {
    const deps = project();

    expect(await init(deps)).toBe(0);

    const created = ["package.json", ...SCAFFOLD];
    expect(deps.displayer.printed).toEqual(createdLines(created));
    expect(deps.displayer.errors).toEqual([]);
    expect(scaffolded(deps.fs)).toEqual(created.toSorted());
    expect(JSON.parse(await read(deps.fs, "package.json"))).toEqual({
      name: "thunderjar-config",
      private: true,
      type: "module",
      dependencies: { thunderjar: "latest" },
    });
    expect(await read(deps.fs, ".gitignore")).toBe("_generated/\n.data/\nlogs/\nnode_modules/\n");
  });

  test("its config keeps images local, and run results in a SQLite file", async () => {
    const deps = project();
    await init(deps);

    const config = await read(deps.fs, "thunderjar.config.ts");
    expect(config).toStartWith('import { declareConfig, sqliteStore } from "thunderjar";\n\nexport default declareConfig({\n');
    expect(config).toContain("\n  imageStore: null,\n");
    expect(config).toContain('\n  runDataStore: sqliteStore({ path: "./.thunderjar/.data/runs.sqlite" }),\n});\n');
  });

  test("compare-models runs Claude Code on two models", async () => {
    const deps = project();
    await init(deps);

    expect(await read(deps.fs, "test-cases/compare-models.ts")).toContain(`export default declareTestCase({
  baseImage: ["node20"],
  codeState: ["baseline"],
  promptSet: ["snerk"],
  harnessModel: ["claude-code-2.1.311/claude-haiku-4-5-20251001", "claude-code-2.1.311/claude-haiku-5-5"],
  task: "is-prime",
  initialPrompt: ["plain"],
  iterations: 1,
});
`);
  });

  test("compare-harnesses runs one model in the three harnesses", async () => {
    const deps = project();
    await init(deps);

    expect(await read(deps.fs, "test-cases/compare-harnesses.ts")).toContain(`  harnessModel: [
    "claude-code-2.1.311/claude-haiku-5-5",
    "copilot-1.0.105/claude-haiku-5.5",
    "opencode-1.19.5/opencode/claude-haiku-5-5",
  ],
`);
  });

  test("outside a git repository, its code state leaves /workspace empty, and says how to clone one", async () => {
    const deps = project();
    await init(deps);

    const baseline = await read(deps.fs, `${P}/codeStates/baseline/index.ts`);
    expect(baseline).toContain("export default declareCodeState({});");
    expect(baseline).toContain("//     applyParameter: (config) => `RUN git clone --quiet ${config.repo} /workspace \\\\\n");
    expect(deps.process.calls).toEqual([{ argv: ["git", "rev-parse", "--verify", "--quiet", "HEAD"], cwd: DIR }]);
  });

  test.each([
    ["claude-code-2.1.311", "claudeCode", "2.1.311"],
    ["copilot-1.0.105", "copilot", "1.0.105"],
    ["opencode-1.19.5", "opencode", "1.19.5"],
  ])("its %s harness is the library's, pinned by its folder", async (folder, helper, version) => {
    const deps = project();
    await init(deps);

    const harness = await read(deps.fs, `${P}/harnessModels/${folder}/index.ts`);
    expect(harness).toStartWith(`import { ${helper} } from "thunderjar";\n`);
    expect(harness).toEndWith(`\nexport default ${helper}({ version: "${version}" });\n`);
  });

  test("its base image gives every user a git identity", async () => {
    const deps = project();
    await init(deps);

    expect(await read(deps.fs, `${P}/baseImages/node20/index.ts`)).toContain(`RUN git config --system user.name "Thunderjar agent" \\\\
  && git config --system user.email agent@thunderjar.invalid\``);
  });

  test("every declaration it scaffolds imports thunderjar, and has a default export", async () => {
    const deps = project();
    await init(deps);

    // A file whose name has a further dot, like a measurement's `isPrime.test.ts`, comes with a declaration.
    const declarations = scaffolded(deps.fs).filter((path) => /^[^.]+\.ts$/.test(path.slice(path.lastIndexOf("/") + 1)));
    expect(declarations).toHaveLength(14);
    for (const path of declarations) {
      const text = await read(deps.fs, path);
      expect(text, path).toMatch(/^import \{ [\w, ]+ \} from "thunderjar";\n/);
      expect(text, path).toContain("\nexport default ");
    }
  });

  test("its Bun test imports the container run's file when measured, and the reference beside it otherwise", async () => {
    const deps = project();
    await init(deps);

    expect(await read(deps.fs, `${MEASUREMENTS}/isPrime.test.ts`)).toStartWith(`import { expect, test } from "bun:test";

const { isPrime }: typeof import("./isPrime.reference.ts") = await import(Bun.env.THUNDERJAR_SUBJECT ?? "./isPrime.reference.ts");

test("2 is prime", () => expect(isPrime(2)).toBe(true));
`);
    expect(await read(deps.fs, `${MEASUREMENTS}/isPrime.reference.ts`)).toStartWith("export function isPrime(n: number): boolean {\n");
  });

  test("its shell measurement reads isPrime.ts with Bun, without blocking, and each metric reads the command's stdout", async () => {
    const deps = project();
    await init(deps);

    const shape = await read(deps.fs, `${MEASUREMENTS}/isPrimeShape.ts`);
    expect(shape).toContain(`    command: String.raw\`bun -e '
      const src = (await Bun.file("isPrime.ts").text()).trimEnd();
      console.log(JSON.stringify({
        lines: src.split("\\n").length,
        comments: (src.match(/^\\s*\\/\\//gm) ?? []).length,
        exports: (src.match(/^export /gm) ?? []).length,
      }));'\`,
`);
    expect(shape).not.toContain("Sync");
    expect(shape).toContain('    lines: { score: (v) => shape(v)?.lines, stat: "median", better: "lower" },\n');
  });

  test("run again, it creates only what's missing and leaves the rest as it was", async () => {
    const deps = project();
    await init(deps);
    await deps.fs.write(`${ROOT}/thunderjar.config.ts`, "// edited\n");
    await deps.fs.remove(`${ROOT}/test-cases/compare-models.ts`);
    const again = { ...deps, displayer: new FakeDisplayer() };

    expect(await init(again)).toBe(0);

    expect(again.displayer.printed).toEqual([
      "Created .thunderjar/test-cases/compare-models.ts",
      ...["package.json", ...SCAFFOLD].filter((path) => path !== "test-cases/compare-models.ts").map((path) => `Exists  .thunderjar/${path}`),
    ]);
    expect(await read(deps.fs, "thunderjar.config.ts")).toBe("// edited\n");
    expect(await read(deps.fs, "test-cases/compare-models.ts")).toContain("declareTestCase");
  });
});

describe("init, in a project with its own package.json", () => {
  test("gets no nested one, and its own is left as it was", async () => {
    const rootPackage = '{ "name": "widgets" }\n';
    const deps = project({ "package.json": rootPackage });

    expect(await init(deps)).toBe(0);

    expect(deps.displayer.printed).toEqual(createdLines(SCAFFOLD));
    expect(scaffolded(deps.fs)).toEqual(SCAFFOLD.toSorted());
    expect(await read(deps.fs, ".gitignore")).toBe("_generated/\n.data/\nlogs/\n");
    expect(await deps.fs.readText(`${DIR}/package.json`)).toBe(rootPackage);
  });
});

describe("init, in a git repository", () => {
  const HEAD = "3f2a9c1d5e7b8a6f4c0d2e1b9a8c7d6e5f4a3b2c";

  test("with an origin, its code state clones it at the project's commit", async () => {
    const deps = project({}, gitAt(HEAD, "https://github.com/acme/widgets.git"));

    expect(await init(deps)).toBe(0);

    expect(await read(deps.fs, `${P}/codeStates/baseline/index.ts`)).toBe(`import { declareCodeState } from "thunderjar";

// The project's repository, cloned into /workspace at a commit. The commit must be pushed, so the
// build can fetch it. Pin a commit, never a branch: the same text must always build the same thing.
export default declareCodeState({
  config: {
    repo: "https://github.com/acme/widgets.git",
    commit: "${HEAD}",
  },
  applyParameter: (config) => \`RUN git clone --quiet \${config.repo} /workspace \\\\
  && git -C /workspace checkout --quiet --detach \${config.commit} \\\\
  && git -C /workspace remote remove origin\`,
});
`);
    expect(deps.process.calls.map(({ cwd }) => cwd)).toEqual([DIR, DIR]);
  });

  test("without an origin, it's treated as outside one", async () => {
    const deps = project({}, gitAt(HEAD));

    expect(await init(deps)).toBe(0);

    expect(await read(deps.fs, `${P}/codeStates/baseline/index.ts`)).toContain("export default declareCodeState({});");
  });

  test("before its first commit, it's treated as outside one, and its origin isn't asked for", async () => {
    const process = new FakeProcess().on(["git", "rev-parse", "--verify", "--quiet", "HEAD"], { exitCode: 1 });
    const deps = project({}, process);

    expect(await init(deps)).toBe(0);

    expect(await read(deps.fs, `${P}/codeStates/baseline/index.ts`)).toContain("export default declareCodeState({});");
    expect(process.calls).toHaveLength(1);
  });
});

describe("init, in a project that already has a .thunderjar/ folder", () => {
  test("doesn't say it created the folder", async () => {
    const deps = project({ ".thunderjar/notes.md": "mine\n" });

    await init(deps);

    expect(deps.displayer.printed[0]).toBe("Created .thunderjar/package.json");
    expect(await read(deps.fs, "notes.md")).toBe("mine\n");
  });
});
