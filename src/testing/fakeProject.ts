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

// A Thunderjar project held in memory, for tests of code that loads one: a FakeFs with its files,
// and a FakeModuleLoader with what each declaration file exports.
import { declareBaseImage, declareCodeState, declareConfig, declareHarness, declareInitialPrompt, declarePromptSet, declareTestCase, sqliteStore } from "../export/declarations.ts";
import { writeModel, writePrompt, writeRunScript } from "../export/files.ts";
import { FakeFs } from "../services/Fs/FakeFs.ts";
import { type FakeModule, FakeModuleLoader } from "../services/ModuleLoader/FakeModuleLoader.ts";

/** What a task folder holds, each by name: the default export of `initial-prompts/<name>.ts` and of `measurements/<name>.ts`. */
export type FakeTask = {
  initialPrompts?: Record<string, unknown>;
  measurements?: Record<string, unknown>;
  /** The text of its `description.md`. */
  description?: string;
};

/**
 * A project, as what its declaration files export by default: write each as its `declareX(...)`
 * call, as a project's file does, or as anything else to see it rejected.
 */
export type FakeProjectDescription = {
  /** The project's folder, which holds `.thunderjar/`. `/project` by default. */
  dir?: string;
  /** The default export of `thunderjar.config.ts`. No file without it. */
  config?: unknown;
  /** By name: the default export of `test-cases/<name>.ts`. */
  testCases?: Record<string, unknown>;
  /** By name: the default export of `parameters/<folder>/<name>/index.ts`. */
  baseImages?: Record<string, unknown>;
  codeStates?: Record<string, unknown>;
  promptSets?: Record<string, unknown>;
  /** By name: the default export of `parameters/harnessModels/<name>/index.ts`. */
  harnesses?: Record<string, unknown>;
  /** By name: `parameters/tasks/<name>/`. A task with nothing in it is still a folder. */
  tasks?: Record<string, FakeTask>;
  /** Other files, by path relative to `.thunderjar/`, each with its text: e.g. `parameters/promptSets/tidy/files/AGENTS.md`. */
  files?: Record<string, string>;
  /**
   * Other module files, by path relative to `.thunderjar/`: all of a module's exports, e.g.
   * `{ notDefault: 1 }`, or the error that loading it rejects with. Wins over the fields above.
   */
  modules?: Record<string, FakeModule>;
};

export type FakeProject = {
  fs: FakeFs;
  moduleLoader: FakeModuleLoader;
  /** The project's folder: what `env.cwd` is when a command is run in it. */
  dir: string;
  /** Its `.thunderjar/` folder: the `root` that the config functions take. */
  root: string;
};

/**
 * The project `description` describes, in memory: `fs` has a file for each declaration, and
 * `moduleLoader` gives its exports. Nothing is checked, so a test can describe a broken project.
 */
export function fakeProject(description: FakeProjectDescription = {}): FakeProject {
  const dir = description.dir ?? "/project";
  const root = `${dir === "/" ? "" : dir}/.thunderjar`;
  const files: Record<string, string> = {};
  const modules: Record<string, FakeModule> = {};
  const declare = (path: string, declaration: unknown) => {
    files[`${root}/${path}`] = `// ${path}, held by the FakeModuleLoader\n`;
    modules[`${root}/${path}`] = { default: declaration };
  };
  const folder = (name: string, declarations: Record<string, unknown> = {}) => {
    for (const [each, declaration] of Object.entries(declarations)) declare(`parameters/${name}/${each}/index.ts`, declaration);
  };

  if (description.config !== undefined) declare("thunderjar.config.ts", description.config);
  for (const [name, testCase] of Object.entries(description.testCases ?? {})) declare(`test-cases/${name}.ts`, testCase);
  folder("baseImages", description.baseImages);
  folder("codeStates", description.codeStates);
  folder("promptSets", description.promptSets);
  folder("harnessModels", description.harnesses);
  const taskFolders: string[] = [];
  for (const [name, task] of Object.entries(description.tasks ?? {})) {
    const taskDir = `parameters/tasks/${name}`;
    taskFolders.push(`${root}/${taskDir}`);
    for (const [prompt, declaration] of Object.entries(task.initialPrompts ?? {})) declare(`${taskDir}/initial-prompts/${prompt}.ts`, declaration);
    for (const [measurement, declaration] of Object.entries(task.measurements ?? {})) declare(`${taskDir}/measurements/${measurement}.ts`, declaration);
    if (task.description !== undefined) files[`${root}/${taskDir}/description.md`] = task.description;
  }
  for (const [path, text] of Object.entries(description.files ?? {})) files[`${root}/${path}`] = text;
  for (const [path, module] of Object.entries(description.modules ?? {})) {
    files[`${root}/${path}`] ??= `// ${path}, held by the FakeModuleLoader\n`;
    modules[`${root}/${path}`] = module;
  }

  const fs = new FakeFs(files);
  // FakeFs's mkdir only records the folder, so it's done by the time anything awaits.
  for (const made of [root, ...taskFolders]) void fs.mkdir(made);
  return { fs, moduleLoader: new FakeModuleLoader(modules), dir, root };
}

/**
 * A small valid project: one test case, `example`, naming one of each parameter. Spread it to
 * add to it or replace a part, e.g. `fakeProject({ ...smallProject(), testCases: { mine } })`.
 * Its harness, `fake-harness`, has the models `small` and `large`, and needs no environment variable.
 */
export function smallProject(): Required<Pick<FakeProjectDescription, "config" | "testCases" | "baseImages" | "codeStates" | "promptSets" | "harnesses" | "tasks">> {
  return {
    config: declareConfig({ imageStore: null, runDataStore: sqliteStore({ path: "./.thunderjar/.data/runs.sqlite" }) }),
    testCases: {
      example: declareTestCase({
        baseImage: ["node20"],
        codeState: ["baseline"],
        promptSet: ["tidy"],
        harnessModel: ["fake-harness/small"],
        task: "is-prime",
        initialPrompt: ["plain"],
        iterations: 1,
      }),
    },
    baseImages: { node20: declareBaseImage({ applyParameter: () => "FROM node:20-bookworm" }) },
    codeStates: { baseline: declareCodeState({}) },
    promptSets: { tidy: declarePromptSet({ applyParameter: () => 'RUN echo "Write small functions." > /workspace/AGENTS.md' }) },
    harnesses: {
      "fake-harness": declareHarness({
        models: { small: [], large: [] },
        version: "1.0.0",
        applyParameter: (_config, ctx) => [`RUN echo "install fake-harness@${ctx.version}"`, writeModel(ctx.modelId), writeRunScript("echo done > /thunderjar/result.json")].join("\n"),
        collectReply: (raw) => raw.trim(),
      }),
    },
    tasks: {
      "is-prime": {
        initialPrompts: { plain: declareInitialPrompt({ applyParameter: () => writePrompt("Write isPrime.ts."), timeoutSeconds: 600 }) },
        measurements: {},
      },
    },
  };
}
