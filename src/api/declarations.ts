// The `declareX()` functions that a `.thunderjar/` file's default export is wrapped in. Each
// returns what it is given: the point is the type of its argument.
import type {
  BaseImageNames,
  CodeStateNames,
  HarnessModelNames,
  InitialPromptNamesByTask,
  PromptSetNames,
  TaskNames,
} from "./parameterNames.ts";
import type { AnySchedulerDeclaration } from "./scheduler.ts";

// Each declareX() marks what it returns with its own name, so the config loader can tell a wrapped
// default export from a bare one. Symbol.for, so the mark is recognised even when the user's
// project resolves a different copy of this module.
const DECLARED_BY = Symbol.for("thunderjar.declaredBy");

function declared<T extends object>(declareFn: string, value: T): T {
  if ((typeof value === "object" && value !== null) || typeof value === "function") {
    Object.defineProperty(value, DECLARED_BY, { value: declareFn, configurable: true });
  }
  return value;
}

/** The name of the declareX() function `value` was returned from, if any. */
export function declaredBy(value: unknown): string | undefined {
  if ((typeof value !== "object" || value === null) && typeof value !== "function") return undefined;
  const mark = (value as { [DECLARED_BY]?: unknown })[DECLARED_BY];
  return typeof mark === "string" ? mark : undefined;
}

// --- applyParameter ---
//
// Each parameter's `applyParameter(config, ctx)` returns the Dockerfile fragment that applies it
// to the prerun image; see src/execution/prerunDockerfile.ts for the order they are built in.
// `config` is the declaration's own `config`, as written (undefined if it has none).

/** What every fragment gets. */
export type FragmentCtx = Record<never, never>;

/**
 * What a fragment gets when its parameter is a folder. `dir` is where the folder's `files/` folder
 * is in the build context, so the files kept there can be copied in: `COPY ${ctx.dir}/ /workspace/`,
 * or `COPY ${ctx.dir}/scripts/ /opt/agent/` for `files/scripts/`. Nothing else of the folder is in the
 * build context, not even its `index.ts`, and nothing of any other parameter's folder.
 * It names the parameter's role, not its folder, so renaming the folder changes nothing.
 */
export type ApplyParameterCtx = FragmentCtx & {
  dir: string;
};

/** What `resolve` gets, to look up what a floating parameter currently means. */
export type ResolveCtx = {
  /**
   * Runs `command` with `sh -c` on the host, in the root of the repository the project is in (or
   * the project's folder, outside one). Returns its stdout, trimmed. Throws on a non-zero exit.
   */
  exec(command: string): Promise<string>;
};

/** What `resolve` can return: anything JSON can hold, so it can be recorded with each run. */
export type Resolved = string | number | boolean | null | Resolved[] | { [key: string]: Resolved };

/**
 * @docs
 * @kind heading
 * @name Shared parameter options
 * @description
 * Common configuration for all parameters. 
 */

/**
 * A parameter declaration's `config`, its optional `resolve`, and the `applyParameter` that
 * receives them. Methods, so a declaration with any `config` is still a `XDeclaration<unknown>`
 * once loaded.
 *
 * `resolve` is for a floating parameter, such as a branch's latest commit. Thunderjar calls it on
 * the host, once per execution (`run`), before anything is hashed, and passes its
 * result to `applyParameter` as `ctx.resolved`. It must only read: a `git
 * fetch` is fine, building or writing anything isn't. It isn't hashed itself: only the text it ends
 * up in is, so a value no fragment uses changes nothing. Each run records it beside the parameter.
 * Declare it before `applyParameter`, so `ctx.resolved`'s type is inferred from it.
 */
type Applies<C, Ctx, R> = {
  /**
   * @docs
   * @name config
   * @type {C}
   * @default undefined
   * @description
   * Arbitrary values, passed to `resolve` and `applyParameter`, as written.
   * 
   * This value is purely for developer ergonomics, so it can be easily referenced by the `resolve` and `applyParameter` functions.
   */
  config?: C;
  /**
   * @docs
   * @name resolve
   * @type {(config: C, ctx: { exec(command: string): Promise<string> }) => Resolved | Promise<Resolved>}
   * @description
   * Runs before the `applyFunction` does. Resolves to any arbitrary value. 
   * 
   * Use this to resolve any non-determistic values that the `applyFunction` depends on. The commits that git refs refer for example.
   *
   * ```ts
   * resolve: (config, ctx) => ctx.exec(`git ls-remote ${config.repo} main | cut -f1`),
   * ```
   */
  resolve?(config: C, ctx: ResolveCtx): R | Promise<R>;
  /**
   * @docs
   * @name applyParameter
   * @type {(config: C, ctx: { dir: string; resolved: R }) => string}
   * @description
   * Returns the Dockerfile fragment that applies the parameter to the prerun image. `ctx.dir` is
   * where the parameter folder's `files/` folder is in the build context.
   *
   * ```ts
   * applyParameter: (_config, ctx) => `COPY ${ctx.dir}/ /workspace/`,
   * ```
   */
  applyParameter?(config: C, ctx: Ctx & { resolved: R }): string;
};

/** What a declaration's `resolve` returns, or undefined if it has none. */
type ResolvedOf = Resolved | undefined;

/**
 * @docs
 * @kind heading
 * @name declareBaseImage
 * @file parameters/baseImages/<name>/index.ts
 * @description
 * The image the agent runs in. Its `applyParameter` is required, and must start with `FROM`.
 *
 * ```ts
 * export default declareBaseImage({
 *   applyParameter: () => `FROM node:20-bookworm
 * RUN npm install --global bun@1.3.14`,
 * });
 * ```
 */

/** A base image's fragment is required: it carries the prerun image's `FROM`. */
export type BaseImageDeclaration<C = unknown, R = unknown> = Applies<C, ApplyParameterCtx, R> & {
  applyParameter(config: C, ctx: ApplyParameterCtx & { resolved: R }): string;
  /**
   * @docs
   * @name runOptions
   * @type {string[]}
   * @default []
   * @description
   * Adds extra options to the `docker run` when the container run executes. 
   *
   * ```ts
   * export default declareBaseImage({
   *   applyParameter: () => `FROM node:20-bookworm`,
   *   runOptions: ["--memory", "4g", "--cpus", "2"],
   * });
   * ```
   *
   * would execute as: 
   *
   * ```bash
   * docker run --name <container> --pull <policy> \
   *   -e ANTHROPIC_API_KEY \
   *   --memory 4g --cpus 2 \
   *   -e NAME=value \
   *   --entrypoint sh <prerun image> -c 'sh /thunderjar/thunderjar-run.sh'
   * ```
   *
   */
  runOptions?: string[];
};

export function declareBaseImage<C = undefined, R extends ResolvedOf = undefined>(declaration: BaseImageDeclaration<C, R>): BaseImageDeclaration<C, R> {
  return declared("declareBaseImage", declaration);
}

/**
 * @docs
 * @kind heading
 * @name declareCodeState
 * @file parameters/codeStates/<name>/index.ts
 * @description
 * What is in `/workspace` when the agent starts. Takes only the [shared options](/configuration/reference/shared-options).
 *
 * ```ts
 * export default declareCodeState({
 *   config: { repo: "https://github.com/acme/app.git", commit: "a1b2c3d" },
 *   applyParameter: (config) => `RUN git clone --quiet ${config.repo} /workspace \\
 *     && git -C /workspace checkout --quiet --detach ${config.commit}`,
 * });
 * ```
 */
export type CodeStateDeclaration<C = unknown, R = unknown> = Applies<C, ApplyParameterCtx, R>;

export function declareCodeState<C = undefined, R extends ResolvedOf = undefined>(declaration: CodeStateDeclaration<C, R>): CodeStateDeclaration<C, R> {
  return declared("declareCodeState", declaration);
}

/**
 * @docs
 * @kind heading
 * @name declarePromptSet
 * @file parameters/promptSets/<name>/index.ts
 * @description
 * The `AGENTS.md`, skills and other prompt files the agent sees. Takes only the [shared options](/configuration/reference/shared-options).
 *
 * ```ts
 * export default declarePromptSet({
 *   applyParameter: (_config, ctx) => `COPY ${ctx.dir}/ /workspace/`,
 * });
 * ```
 */
export type PromptSetDeclaration<C = unknown, R = unknown> = Applies<C, ApplyParameterCtx, R>;

export function declarePromptSet<C = undefined, R extends ResolvedOf = undefined>(declaration: PromptSetDeclaration<C, R>): PromptSetDeclaration<C, R> {
  return declared("declarePromptSet", declaration);
}

/**
 * What a harness's fragment gets: `dir`, where its `files/` folder is, its own `version`, and the
 * model ID the test case's pair names, `<harness>/<model ID>`, as the agent is given it.
 */
export type HarnessApplyCtx = ApplyParameterCtx & {
  version: string;
  modelId: string;
  /** The model's settings, from `models`, with each variant's value the pair names, e.g. `{ reasoningEffort: "high" }`. */
  model: Record<string, SettingValue>;
};

/**
 * @docs
 * @kind heading
 * @name declareHarness
 * @file parameters/harnessModels/<harness>/index.ts
 * @description
 * Make a harnessModel pair available. Takes the [shared options](/configuration/reference/shared-options) too.
 *
 * For routine use, use the [presets](/configuration/reference/presets/harness-models) to configure this. 
 * ```ts
 * import { declareHarness, opencode } from "thunderjar";
 *
 * export default declareHarness(opencode({ version: "1.19.5" }));
 * ```
 *
 * If you want to write a custom harness model:
 *
 * ```ts
 * import { declareHarness, writeModel, writeRunScript } from "thunderjar";
 *
 * export default declareHarness({
 *   version: "2.1.311",
 *   models: {
 *     "claude-opus-5-5": [],
 *     "claude-haiku-5-5": [],
 *   },
 *   applyParameter: (_config, ctx) =>
 *     [
 *       // Install the harness
 *       `RUN npm install -g @anthropic-ai/claude-code@${ctx.version}`,
 *        // Create the working directory for thunderjar itself to set some files into
 *       "RUN mkdir -p /thunderjar && chown -R node:node /workspace /thunderjar",
 *        // Writes the model id to a text file - the run script will refer to this 
 *       writeModel(ctx.modelId),
 * 
 *       // Write the run script - note it references the model, as well as the prompt
 *       // Thunderjar runs this script with 
 *       // `sh /thunderjar/thunderjar-run.sh`
 *       // This gives us a nice repeatable execution
 *       // if thunderjar later changes, it doesn't change what 
 *       // happens in the container 
 *
 *       writeRunScript(
 *         `claude -p "$(cat /thunderjar/prompt.txt)" --model "$(cat /thunderjar/model.txt)"` +
 *           `${ctx.model.effort === undefined ? "" : ` --effort ${ctx.model.effort}`}` +
 *           " --output-format json --dangerously-skip-permissions > /thunderjar/result.json",
 *       ),
 *       "USER node",
 *     ].join("\n"),
 *   requiredEnv: [{ oneOf: ["CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY"] }],
 * });
 * ```
 */
export type HarnessDeclaration<C = unknown, R = unknown> = Applies<C, HarnessApplyCtx, R> & {
  /**
   * @docs
   * @name version
   * @type {string}
   * @description
   * **Required.** The version of the agent this harness installs, e.g. `"2.1.311"`.
   * 
   *  Refer to `ctx.version` to access it in `applyParameter`
   */
  version: string;
  /**
   * @docs
   * @name models
   * @type {Record<string, ModelSetting[]>}
   * @description
   * The keys of this object are the _models_ availabble for this harness. 
   * 
   * The array following is a list of _variants_. Use to specify things like effort. 
   * 
   * You will get a full cross product for every variant of that model. 
   * 
   *
   * ```ts
   * // harnessModels/opencode-1.19.5/index.ts
   * models: {
   *   // No settings: opencode-1.19.5/openrouter/openai/gpt-6.1-sol
   *   "openrouter/openai/gpt-6.1-sol": [],
   *   // A fixed setting: still just opencode-1.19.5/openrouter/anthropic/claude-haiku-5.5
   *   "openrouter/anthropic/claude-haiku-5.5": [{ reasoningEffort: "low" }],
   *   // Two variants, crossed: …/claude-opus-5.5/low/8000, …/low/32000, …/high/8000, …/high/32000
   *   "openrouter/anthropic/claude-opus-5.5": [
   *     { reasoningEffort: { values: ["low", "high"] } },
   *     { thinkingTokens: { values: [8000, 32000] } },
   *   ],
   * },
   * ```
   *
   * The model and variant become possible string literals in a test case declaration
   *
   * ```ts
   * export default declareTestCase({
   *   // ...
   *   harnessModel: [
   *     "opencode-1.19.5/openrouter/openai/gpt-6.1-sol",
   *     "opencode-1.19.5/openrouter/anthropic/claude-opus-5.5/high/32000",
   *   ],
   * });
   * ```
   *
   * and are passed into the `applyParameter` via `ctx.modelId` and `ctx.model`
   *
   * ```ts
   * applyParameter: (_config, ctx) => {
   *   // For opencode-1.19.5/openrouter/anthropic/claude-opus-5.5/high/32000:
   *   // ctx.modelId is "openrouter/anthropic/claude-opus-5.5"
   *   // ctx.model is { reasoningEffort: "high", thinkingTokens: 32000 }
   *   return [writeModel(ctx.modelId), writeRunScript(`MAX_THINKING_TOKENS=${ctx.model.thinkingTokens} ...`)].join("\n");
   * },
   * ```
   */
  models: HarnessModels;
  /**
   * @docs
   * @name applyParameter
   * @type {(config, ctx: HarnessApplyCtx) => string}
   * @description
   * **Required.** Dockerfile fragment to needs to install the harness and create `/thunderjar/thunderjar-run.sh`. 
   * 
   * 
   * This script generally should refer to a `/thunderjar/prompt.txt` to recieve the prompt.
   * 
   * The script should write results of the run to /thunderjar/result.json
   */
  applyParameter(config: C, ctx: HarnessApplyCtx & { resolved: R }): string;
  /**
   * @docs
   * @name collectReply
   * @type {(raw: string) => string}
   * @description
   * Determine the agent's final reply, by parsing whatever was in the result.json file. Instruments such as
   * `replyMatches` use this in their measuring measure. 
   */
  collectReply?: (raw: string) => string;
  /**
   * @docs
   * @name collectTokenCosts
   * @type {(raw: string, ctx: { version: string; modelId: string }) => TokenCosts}
   * @description
   * Determine the agent's token costs, by parsing whatever was in the result.json file.
   */
  collectTokenCosts?: TokenCostCollector;
  /**
   * @docs
   * @name collectSkillsInvoked
   * @type {(ctx: SkillsInvokedCtx) => Promise<string[]>}
   * @description
   * This function runs inside the measuring container. Use this to determine what skills were invoked, by, inspecting the run transcripts for example. 
   */
  collectSkillsInvoked?: SkillsInvokedCollector;
  /**
   * @docs
   * @name collectToolCalls
   * @type {(ctx: ToolCallsCtx) => Promise<ToolCall[]>}
   * @description
* This function runs inside the measuring container. Use this to determine what tools were invoked, by, inspecting the run transcripts for example. 
   */
  collectToolCalls?: ToolCallsCollector;
  /**
   * @docs
   * @name collectorsVersion
   * @type {number}
   * @description
   * The version of the harness's `collectSkillsInvoked` and `collectToolCalls`. Raise it when you change either, so a
   * measure taken with the older collectors is marked with an asterisk until it's remeasured.
   * It's stored on each measure, and the store keeps the highest seen of each harness.
   */
  collectorsVersion?: number;
  /**
   * @docs
   * @name requiredEnv
   * @type {(string | { oneOf: string[] })[]}
   * @description
   * The names of the environment variables the harness model needs.
   */
  requiredEnv?: RequiredEnv[];
};

/** What a harness's `collectSkillsInvoked` can read: the measurement container, and the result file's text. */
export type SkillsInvokedCtx = Pick<MeasurementContext, "exec" | "readFile" | "harnessResult" | "workdir">;

/** Reads the names of the skills a run's agent invoked, in the order first invoked. */
export type SkillsInvokedCollector = (ctx: SkillsInvokedCtx) => Promise<string[]>;

/** The skills a run's agent invoked, as its harness's `collectSkillsInvoked` read them, or why there are none. */
export type SkillsInvoked = { outcome: "collected"; skills: string[] } | { outcome: "unavailable"; reason: string };

/**
 * What a tool call was for, in words every harness shares:
 *
 * - `read`: read a file, or list a folder, e.g. Claude Code's `Read`, Copilot's `view`.
 * - `edit`: create, change or delete a file, e.g. `Edit`, `Write`, a patch.
 * - `search`: find files, or text in them, e.g. `Grep`, `Glob`.
 * - `shell`: run a shell command, e.g. Claude Code's `Bash`.
 * - `web`: fetch a page, or search the web.
 * - `skill`: invoke a skill with a skill tool.
 * - `subagent`: start a sub-agent, e.g. `Task`.
 * - `other`: anything else, e.g. a to-do list, an MCP tool. Its `tool` says which.
 */
export type ToolKind = "read" | "edit" | "search" | "shell" | "web" | "skill" | "subagent" | "other";

/** One tool call an agent made, as its harness's `collectToolCalls` read it. */
export type ToolCall = {
  /** The harness's own name for the tool, e.g. Claude Code's `Read`, Copilot's `view`. */
  tool: string;
  kind: ToolKind;
  /** The files or folders its input names, as given, absolute or relative to `workdir`: a `read`'s file, an `edit`'s files, a `search`'s path. */
  paths: string[];
  /** A `shell` call's command. */
  command?: string;
  /** Where a `shell` call's command ran, when its harness records it, e.g. OpenCode's `workdir`. Otherwise, `workdir`. */
  cwd?: string;
};

/** What a harness's `collectToolCalls` can read: the same as `collectSkillsInvoked`. */
export type ToolCallsCtx = SkillsInvokedCtx;

/** Reads every tool call a run's agent made, in order. */
export type ToolCallsCollector = (ctx: ToolCallsCtx) => Promise<ToolCall[]>;

/** A run's tool calls, as its harness's `collectToolCalls` read them, or why there are none. */
export type ToolCalls = { outcome: "collected"; calls: ToolCall[] } | { outcome: "unavailable"; reason: string };

/** A model setting's value. */
export type SettingValue = string | number | boolean;

/**
 * One setting of a model: fixed, e.g. `{ reasoningEffort: "low" }`, or a variant,
 * `{ reasoningEffort: { values: ["low", "high"] } }`, which adds one part to the pair's name.
 */
export type ModelSetting = Record<string, SettingValue | { values: readonly SettingValue[] }>;

/** A harness's models: each model ID, and its settings, one per entry. */
export type HarnessModels = Record<string, readonly ModelSetting[]>;

/** A variable a harness needs, by name, or any one of several, the first that's set. */
export type RequiredEnv = string | { oneOf: string[] };

export function declareHarness<C = undefined, R extends ResolvedOf = undefined>(declaration: HarnessDeclaration<C, R>): HarnessDeclaration<C, R> {
  return declared("declareHarness", declaration);
}

/** One model's tokens, in four buckets priced differently, and its cost if the harness reports one. */
export type ModelTokenCosts = {
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheCreationTokens: number;
  cacheReadTokens: number;
  /** The harness's own estimate, never computed by Thunderjar. Absent if it reports none. */
  costUsd?: number;
  /** How far to trust `costUsd`: `unknown` when the harness's price table didn't know the model. */
  costBasis?: "list" | "managed" | "unknown";
};

/**
 * A container run's token costs, per model, or why there are none: no result file (`absent`), one
 * that couldn't be read (`unparseable`), or one that counted nothing (`notReported`).
 */
export type TokenCosts =
  | { outcome: "collected"; models: ModelTokenCosts[]; /** Time spent waiting on the model, if the harness reports it. */ apiDurationMs?: number }
  | { outcome: "unavailable"; reason: "absent" | "unparseable" | "notReported" };

/**
 * Reads the token costs from what the run script wrote to `/thunderjar/result.json`. Thunderjar
 * calls it only for a result file that exists. A throw is `unparseable`.
 */
export type TokenCostCollector = (raw: string, ctx: { version: string; modelId: string }) => TokenCosts;

/**
  * @docs
 * @kind heading
 * @name declareInitialPrompt
 * @file parameters/tasks/<task>/initial-prompts/<name>.ts
 * @description
 * The initial prompt the agent is given. 
 * 
 * Typically this needs to be stored as a file at `/thunderjar/prompt.txt`  on the container. The `writePrompt` fragment helper assists with this. 
 *
 * ```ts
 * export default declareInitialPrompt({
 *   applyParameter: () => writePrompt("Create a file isPrime.ts exporting a function that tests for primality."),
 *   timeoutSeconds: 600,
 * });
 * ```
 */

/**
 * @docs
 * @name timeoutSeconds
 * @type {number}
 * @description
 * **Required.** How long the harness's run script may run before it's killed.
 */

/**
 * An initial prompt is one file, not a folder, so its fragment has no `ctx.dir`. Its fragment
 * writes the prompt to `/thunderjar/prompt.txt`, for the harness's run script to read, e.g. with
 * `writePrompt`. It may also set WORKDIR, to run the agent in a subfolder. `timeoutSeconds` is how
 * long the run script may run before it's killed.
 */
export type InitialPromptDeclaration<C = unknown, R = unknown> = Applies<C, FragmentCtx, R> & {
  timeoutSeconds: number;
};

export function declareInitialPrompt<C = undefined, R extends ResolvedOf = undefined>(
  declaration: InitialPromptDeclaration<C, R>,
): InitialPromptDeclaration<C, R> {
  return declared("declareInitialPrompt", declaration);
}

// --- Measurements ---

/** What an instrument gives for one measurement of one container run. */
export type MeasurementResult<T> =
  | { outcome: "measured"; data: T }
  /** Nothing to measure, e.g. no file matched. */
  | { outcome: "skipped"; reason?: string }
  /** The instrument itself failed. */
  | { outcome: "erroredWhileMeasuring"; error: Error };


export type MeasurementContext = {
  exec(command: string): Promise<{ stdout: string; stderr: string; exitCode: number }>;
  readFile(path: string): Promise<string>;
  writeFile(path: string, contents: string): Promise<void>;
  /** The files matching `pattern`, relative to `workdir`, sorted. */
  glob(pattern: string): Promise<string[]>;
  /** The text of the result file the run script left, or "" if it left none. */
  harnessResult: string;
  /** The agent's final reply, from its harness's `collectReply`, or why there's none. */
  reply: Reply;
  /** Its reply to each turn, in order: one, unless its initial prompt has several turns. */
  replies: Reply[];
  /** The skills the agent invoked, from its harness's `collectSkillsInvoked`, or why there are none. */
  skillsInvoked(): Promise<SkillsInvoked>;
  /** The tool calls the agent made, from its harness's `collectToolCalls`, or why there are none. */
  toolCalls(): Promise<ToolCalls>;
  workdir: string;
};

/** The agent's final reply, as its harness's `collectReply` read it from the result file, or why there's none. */
export type Reply = { outcome: "collected"; text: string } | { outcome: "unavailable"; reason: string };

/**
 * @docs
 * @kind heading
 * @name declareMeasurement
 * @file parameters/tasks/<task>/measurements/<name>.ts
 * @description
 * Measuring occurs in a _measurement container_ after the original container run is complete. 
 * 
 * Thunderjar comes with several [precanned measuring instruments](/configuration/reference/tasks/instruments)
 *
 * ```ts
 * export default declareMeasurement({
 *   instrument: "grep",
 *   config: { glob: "src/**\/*.ts", pattern: "@ts-ignore" },
 *   metrics: { tsIgnores: { stat: "mean", better: "lower" } },
 * });
 * ```
 *
 * For fully custom measurements, use the `shell` instrument. It runs any command in the
 * measurement container, and by default scores whether it exited 0, e.g. whether the tests pass:
 *
 * ```ts
 * export default declareMeasurement({
 *   instrument: "shell",
 *   config: { command: "bun test" },
 *   metrics: { testsPass: { stat: "rate", better: "higher" } },
 * });
 * ```
 *
 *
 * A metric can also read what the command printed, its `stdout`, e.g. how many TODOs are left:
 *
 * ```ts
 * export default declareMeasurement({
 *   instrument: "shell",
 *   config: { command: "git grep -c TODO -- src | awk -F: '{ n += $2 } END { print n + 0 }'" },
 *   metrics: { todos: { score: (v) => Number(v.stdout.trim()), stat: "mean", better: "lower" } },
 * });
 * ```
 */

/**
 * @docs
 * @name instrument
 * @type {"fileCreated" | "grep" | "bunTestFile" | "replyMatches" | "skillInvoked" | "toolCalled" | "fileRead" | "shell" | "commits" | "filesChanged" | "jsAst"}
 * @description
 * Which instrument to use. Each instrument takes its own `config`, and returns its own value.
 *
 */

/**
 * @docs
 * @name metrics
 * @type {Record<string, { score?: (value) => number | boolean | undefined; stat: Stat; better?: "higher" | "lower" }>}
 * @description
 * **Required**, with at least one entry. Converts an instrument's score into useful values.
 *
 * - `score`: reads the instruments outputed value, and returns a number or a boolean or `undefined` when the metric
 *   doesn't apply to that run. 
 * - `stat`: the one statistic across a permutation's iterations. Booleans: `rate`, `count`.
 *   Numbers: `mean`, `median`, `min`, `max`, `sum`.
 * - `better`: `"higher"` or `"lower"`, if either is better. Left out, neither is.
 *
 * One measurement can give several metrics.
 *
 * ```ts
 * export default declareMeasurement({
 *   instrument: "filesChanged",
 *   config: {},
 *   metrics: {
 *     filesAdded: { score: (v) => v.added.length, stat: "mean" },
 *     deletedFiles: { score: (v) => v.deleted.length > 0, stat: "rate", better: "lower" },
 *   },
 * });
 * ```
 */

/**
 * Each built-in instrument's config, value and default score, by name. An instrument whose
 * value is a number or a boolean has the value as its score by default; one with neither needs
 * a `defaultScore`, or a metric of it a `score` of its own.
 */
export type InstrumentTypes = {
  /** Did the agent leave a file matching `glob`? */
  fileCreated: { config: { glob: string }; value: boolean };
  /** How many lines, across the files matching `glob`, match `pattern`, a JavaScript regular expression? */
  grep: { config: { glob: string; pattern: string }; value: number };
  /**
   * For each JavaScript or TypeScript file matching `glob`, how many syntax tree nodes each of
   * `selectors`, esquery selectors by name, matches? Sorted by path. A file that doesn't parse
   * counts 0 for each, and has `parseError`. A metric needs a `score` of its own.
   */
  jsAst: {
    config: { glob: string; selectors: Record<string, string> };
    value: { file: string; matches: Record<string, number>; parseError?: string }[];
  };
  /**
   * How many tests pass, of all of them, when `test`, a Bun test file at a path relative to the
   * measurement's file, is run with `bun test` against each file matching `subject`? The test
   * finds the subject's absolute path in `Bun.env.THUNDERJAR_SUBJECT`. `total` counts skipped
   * and failed tests too. `files`, other files the test imports, relative to the measurement's file,
   * are written beside it. By default, a metric's score is the pass rate, `passed / total`, and a
   * run of no tests doesn't apply.
   */
  bunTestFile: { config: { subject: string; test: string; files?: string[] }; value: { passed: number; total: number }; defaultScore: number };
  /**
   * Does the agent's reply match `pattern`, a JavaScript regular expression? Its reply to `turn`,
   * counting from 1, of an initial prompt of several turns, or by default its last.
   */
  replyMatches: { config: { pattern: string; turn?: number }; value: boolean };
  /**
   * Did the agent invoke each of `skills`, by name, e.g. `["tj-test-case", "tj-general"]`? Its
   * value is each skill's answer, e.g. `{ "tj-test-case": true, "tj-general": false }`. Read by its
   * harness's `collectSkillsInvoked`, in the measurement container: a run whose harness has none,
   * or whose skills can't be read, is skipped. A metric needs a `score` of its own, e.g. `(v) => v["tj-test-case"]`.
   */
  skillInvoked: { config: { skills: string[] }; value: Record<string, boolean> };
  /**
   * How many tool calls did the agent make of each of `tools`? Each is a `ToolKind` every harness
   * shares, e.g. `shell` or `read`, or a harness's own tool name, e.g. Claude Code's `Read` or
   * Copilot's `view`, which only that harness's runs ever count. Its value is each one's count,
   * e.g. `{ shell: 4, Read: 2 }`. Read by its harness's `collectToolCalls`, in the measurement
   * container: a run whose harness has none, or whose tool calls can't be read, is skipped. A
   * metric needs a `score` of its own, e.g. `(v) => v.shell` or `(v) => v.web > 0`.
   */
  toolCalled: { config: { tools: string[] }; value: Record<string, number> };
  /**
   * Did the agent read a file matching each of `paths`, a path or a glob, relative to `workdir` or
   * absolute? Its value is each one's answer, e.g. `{ "AGENTS.md": true }`. Read from its
   * harness's `collectToolCalls`: a file counts as read when a `read` or `search` call names it,
   * or a shell command reads it with a program such as `cat`, `head`, `sed` or `grep`. So `false`
   * means the agent made no read Thunderjar recognises: a script that opens the file isn't one,
   * nor is a file the harness puts in the agent's context itself, such as Claude Code's CLAUDE.md.
   * Skipped as `toolCalled` is. A metric needs a `score` of its own.
   */
  fileRead: { config: { paths: string[] }; value: Record<string, boolean> };
  /**
   * What `command`, any shell command, did: its exit code, and its stdout, as it is, up to 64 KiB.
   * It runs with `sh -c` in the measurement container, in `workdir`, so it can use whatever the
   * image has installed. By default, a metric's score is whether it exited 0.
   */
  shell: { config: { command: string }; value: { exitCode: number; stdout: string; stdoutTruncated: boolean }; defaultScore: boolean };
  /**
   * The commits the agent made since the start, `refs/thunderjar/start` to `HEAD`, oldest first.
   * Only committed work: uncommitted changes aren't in it. The count is `v.length`. The author is
   * left out: in a run it's always the agent. A metric needs a `score` of its own. `skipped` when
   * the workspace isn't a git repository, or has no `refs/thunderjar/start`.
   */
  commits: { config: Record<string, never>; value: Commit[] };
  /**
   * Everything changed since the start, `refs/thunderjar/start`, committed or not, as one
   * `FileChanges`. Untracked files count as added, git-ignored ones, e.g. `node_modules`, are left
   * out. A rename is a deletion plus an addition. `glob` limits it to the paths matching it. The
   * measurement fails in a workspace that isn't a git repository.
   */
  filesChanged: {
    config: {
      /** Only report paths matching this. Default: every path. */
      glob?: string;
    };
    value: FileChanges;
  };
};

/** Files changed, as paths relative to the workspace, like `glob` elsewhere. */
export type FileChanges = {
  added: string[];
  modified: string[];
  deleted: string[];
};

/** A commit the agent made. */
export type Commit = {
  sha: string;
  /** The whole commit message. */
  message: string;
  /** What this commit changed, against its first parent. */
  files: FileChanges;
};

export type InstrumentName = keyof InstrumentTypes;

/** What an instrument returns for one run: the measure. */
export type ValueOf<I extends InstrumentName> = InstrumentTypes[I]["value"];

/** What a metric's score is: a number or a boolean. */
export type Score = number | boolean;

/** Every statistic a metric can have. */
export type Stat = "rate" | "count" | "mean" | "median" | "min" | "max" | "sum";

/** The statistics that combine scores of type `S`: booleans by `rate` or `count`, numbers by the rest. */
export type StatFor<S> = [S] extends [boolean] ? "rate" | "count" : [S] extends [number] ? "mean" | "median" | "min" | "max" | "sum" : never;

/** Whether a higher or a lower score is better. */
export type Better = "higher" | "lower";

/**
 * The score a metric of instrument `I` has without a `score`: the instrument's default score, or
 * its value, if that's a number or a boolean. `never` if it has neither, so `score` is required.
 */
export type DefaultScoreOf<I extends InstrumentName> = InstrumentTypes[I] extends { defaultScore: infer D }
  ? D
  : [ValueOf<I>] extends [boolean]
  ? boolean
  : [ValueOf<I>] extends [number]
  ? number
  : never;

/** The scores statistic `T` combines: booleans for `rate` and `count`, numbers for the rest. */
export type ScoreFor<T extends Stat> = T extends "rate" | "count" ? boolean : number;

/**
 * One metric of instrument `I`, whose statistic is `T`. Its `score` must return what `T`
 * combines, or undefined. Leaving it out reads the instrument's default score, so it's required
 * where `T` doesn't combine that, or the instrument has none.
 *
 * The statistic decides the score's type, rather than the score the statistic's: TypeScript
 * infers `stat` first, so a `score`'s return type can't be checked against it the other way round.
 */
export type MetricOf<I extends InstrumentName, T extends Stat = Stat> = { stat: T; better?: Better } & ([DefaultScoreOf<I>] extends [never]
  ? { score: (value: ValueOf<I>) => ScoreFor<T> | undefined }
  : T extends StatFor<DefaultScoreOf<I>>
  ? { score?: (value: ValueOf<I>) => ScoreFor<T> | undefined }
  : { score: (value: ValueOf<I>) => ScoreFor<T> | undefined });

/** A metric as loaded at runtime, whatever its instrument. */
export type Metric = { score?: (value: never) => unknown; stat: Stat; better?: Better };

declare const metricNames: unique symbol;

/**
 * What `declareMeasurement` returns: the declaration, remembering its metric names for the type
 * checker only (`measure()` types its metrics by them). There's no such property at runtime.
 */
export type DeclaredMeasurement<Name extends string = string> = MeasurementDeclaration & { readonly [metricNames]?: Name };

/** A measurement as loaded at runtime: an instrument, its config, and its metrics, by name. */
export type MeasurementDeclaration = {
  [I in InstrumentName]: {
    instrument: I;
    config: InstrumentTypes[I]["config"];
    metrics: Record<string, Metric>;
  };
}[InstrumentName];

/**
 * An instrument, its config, and its metrics. A `config` that doesn't fit the instrument is a
 * type error, and so is a metric's `stat` that doesn't fit its score: its `score`'s, or else the
 * instrument's default score's.
 */
export function declareMeasurement<I extends InstrumentName, T extends Record<string, Stat>>(declaration: {
  instrument: I;
  config: InstrumentTypes[I]["config"];
  metrics: { [K in keyof T]: MetricOf<I, T[K]> };
}): DeclaredMeasurement<keyof T & string> {
  return declared("declareMeasurement", declaration) as unknown as DeclaredMeasurement<keyof T & string>;
}

/**
 * @docs
 * @kind heading
 * @name declareTestCase
 * @file test-cases/<name>.ts
 * @description
 * Which parameters to run, and how often. Every list is crossed with every other, and each
 * combination runs `iterations` times. Run `thunderjar generate` after adding a parameter, so its
 * name type-checks here.
 *
 * ```ts
 * export default declareTestCase({
 *   baseImage: ["node20"],
 *   codeState: ["baseline"],
 *   promptSet: ["snerk"],
 *   harnessModel: ["claude-code-2.1.311/claude-sonnet-5-5"],
 *   task: "is-prime",
 *   initialPrompt: ["plain"],
 *   iterations: 5,
 * });
 * ```
 */

/**
 * Every name must be declared under `parameters/`, and each initial prompt must be one of
 * `task`'s, once `thunderjar generate` has run.
 */
export type TestCaseDeclaration<T extends TaskNames = TaskNames> = {
  /** @docs @name baseImage @type {BaseImageName[]} @description The base images to include in this test case. Folders under `parameters/baseImages/`. */
  baseImage: BaseImageNames[];
  /** @docs @name codeState @type {CodeStateName[]} @description The code states to include in this test case. Folders under `parameters/codeStates/`. */
  codeState: CodeStateNames[];
  /** @docs @name promptSet @type {PromptSetName[]} @description The prompt sets to include in this test case. Folders under `parameters/promptSets/`. */
  promptSet: PromptSetNames[];
  /**
   * @docs
   * @name harnessModel
   * @type {`${harness}/${modelId}`[]}
   * @description
   * The harness model pairs to include in this test case. Each is a folder under
   * `parameters/harnessModels/`, and the model ID to give it.
   */
  harnessModel: HarnessModelNames[];
  /** @docs @name task @type {TaskName} @description The task for this test case. A folder under `parameters/tasks/`. */
  task: T;
  /** @docs @name initialPrompt @type {InitialPromptName[]} @description The initial prompts to include in this test case. Files in that task's `initial-prompts/`. */
  initialPrompt: (T extends keyof InitialPromptNamesByTask ? InitialPromptNamesByTask[T] : never)[];
  /** @docs @name iterations @type {number} @description How many times to run each permutation. */
  iterations: number;
  /**
   * @docs
   * @name env
   * @type {Record<string, string>}
   * @default {}
   * @description
   * Environment variables the agent's containers are given, with their values, e.g.
   * `{ NODE_ENV: "test" }`. Not secret: each run records them, and its postrun image keeps them,
   * so its measurement containers see them too. They don't change any hash, so changing one doesn't rebuild a prerun image. For a secret, use
   * `secretEnv`.
   * 
   * 🙋‍♂️ It seems like a mistake that these wouldn't change the hash. 
   */
  env?: Record<string, string>;
  /**
   * @docs
   * @name secretEnv
   * @type {string[]}
   * @default []
   * @description
   * The names of more environment variables the agent's containers are given, e.g.
   * `["DATABASE_URL"]`, each passed as `docker run -e NAME`, so its value comes from the shell
   * that runs Thunderjar, as a harness's `requiredEnv` does. 
   * 
   * These values are scrubbed before the postrun image is serialised.
   */
  secretEnv?: string[];
};

export function declareTestCase<T extends TaskNames>(declaration: TestCaseDeclaration<T>): TestCaseDeclaration<T> {
  return declared("declareTestCase", declaration);
}

export type SqliteStore = { kind: "sqlite"; path: string };

/**
 * A SQLite file: `path` is relative to the project folder, the one holding `.thunderjar/`, unless
 * absolute. A file written by an older Thunderjar, in a format this one doesn't read, is deleted
 * the first time a command uses it, saying so.
 */
export function sqliteStore(options: { path: string }): SqliteStore {
  return { kind: "sqlite", ...options };
}

export type PostgresStore = { kind: "postgres"; urlEnv: string; schema?: string; adminUrlEnv?: string };

/**
 * A Postgres database, shared by every machine that runs Thunderjar against it. `urlEnv` names
 * the environment variable holding its connection URL, e.g. `postgres://user:pass@host/db`, so
 * no credential is ever in the config. Its tables are in `schema`, default `thunderjar`, created and updated by
 * `thunderjar db migrate` with the URL in `adminUrlEnv`, default `THUNDERJAR_DB_URL_ADMIN`: the
 * URL in `urlEnv` needs only to select, insert and update.
 */
export function postgresStore(options: { urlEnv: string; schema?: string; adminUrlEnv?: string }): PostgresStore {
  return { kind: "postgres", ...options };
}

export type RunDataStoreDeclaration = SqliteStore | PostgresStore;

export type ImageStore = {
  repository: string;
  /**
   * A command `purge image` runs to delete one image from the store, when its registry refuses
   * the standard delete (`DELETE /v2/<name>/manifests/<digest>`), as some do. It's run once per
   * image, in the project folder, with the image's reference added as its last argument, e.g.
   * `["./scripts/delete-image.sh"]` runs `./scripts/delete-image.sh ghcr.io/acme/images:<tag>`.
   * Exiting 0 means the image is gone. Without it, an image the registry won't delete stays.
   */
  deleteCommand?: string[];
};

/**
 * What prerun builds are given beside their build context, for a fragment that needs a credential
 * at build time only, e.g. to clone a private repository. Never in an image layer, the run data, or
 * any hash: Docker reads each secret from Thunderjar's environment as it builds.
 */
export type BuildOptions = {
  /**
   * Each passed as `docker build --secret id=<id>,env=<env>`, for a fragment to mount for one
   * `RUN`, at `/run/secrets/<id>`: `RUN --mount=type=secret,id=github git clone
   * "https://x-access-token:$(cat /run/secrets/github)@github.com/acme/private.git" /workspace`.
   * `run` stops if `env` is unset.
   */
  secrets?: { id: string; env: string }[];
  /** Passes the host's SSH agent as `docker build --ssh default`, for `RUN --mount=type=ssh git clone git@github.com:…`. */
  ssh?: boolean;
  /**
   * How many prerun images `run` builds at once: 1, one after another, by default.
   * Builds run on the runtime, if there's one, or else on the machine that runs Thunderjar, so set
   * it to what that machine's CPU, memory and network can take. With more than 1, or a runtime
   * concurrency above 1, `run` starts each iteration as soon as its own prerun image is ready,
   * without waiting for the rest.
   */
  concurrency?: number;
};

/**
 * Where `run` builds images and runs containers, instead of the local Docker daemon: any
 * command that takes the `docker` CLI's arguments. Thunderjar puts `command` in front of each
 * `docker` subcommand it would run, e.g. `["docker", "--context", "cloud"]`,
 * `["docker", "-H", "ssh://me@build-host"]` or `["podman", "--remote"]`.
 *
 * Prerun images are built on it, and pushed from it to the image store. It pulls those the store
 * already had and it doesn't, so
 * `imageStore` must be set, and the runtime must be able to pull from it, and push to it: its
 * registry login is set up on the runtime, not by Thunderjar. `thunderjar doctor` checks it.
 */
export type RuntimeConfig = {
  command: string[];
  /**
   * How many containers run on it at once: 1, one after another, by default. Each is an agent,
   * with its builds and tests, so set it to what the runtime's CPU and memory can take.
   * `run --concurrency` overrides it.
   */
  concurrency?: number;
  /**
   * A command `run` runs once per execution, before anything runs on the runtime, e.g. to start
   * it, or size it for the execution. It's given `THUNDERJAR_CONCURRENCY` (how many containers will
   * run at once), `THUNDERJAR_CONTAINERS` (how many runs the execution has: every iteration of
   * every permutation) and `THUNDERJAR_EXECUTION_ID`. If it exits non-zero, nothing is run.
   * `run --dry-run` doesn't run it.
   */
  beforeExecution?: string[];
  /**
   * A command `run` runs once the execution ends, whether it succeeded or failed, e.g. to stop
   * the runtime. It's given the same variables as `beforeExecution`. Not run if
   * `beforeExecution` failed.
   */
  afterExecution?: string[];
  /** @deprecated Renamed `beforeExecution`: it runs once per execution, not per run. */
  beforeRun?: string[];
  /** @deprecated Renamed `afterExecution`: it runs once per execution, not per run. */
  afterRun?: string[];
};

/**
 * @docs
 * @kind heading
 * @name declareConfig
 * @file thunderjar.config.ts
 * @description
 * Where images and run data are kept.
 *
 * ```ts
 * export default declareConfig({
 *   project: "widgets",
 *   imageStore: null,
 *   runDataStore: sqliteStore({ path: "./run-data.sqlite" }),
 * });
 * ```
 */
export type ConfigDeclaration = {
  /**
   * @docs
   * @name project
   * @type {string}
   * @description
   * The name this project's runs are recorded under. Every command reads and writes only this
   * project's runs, so several projects can share one run data store, e.g. one Postgres schema,
   * without seeing each other's.
   *
   * Lower-case letters, digits, `-` and `_`.
   *
   * ```ts
   * export default declareConfig({
   *   project: "widgets",
   *   imageStore: null,
   *   runDataStore: postgresStore({ urlEnv: "THUNDERJAR_DB_URL" }),
   * });
   * ```
   */
  project: string;
  /**
   * @docs
   * @name imageStore
   * @type {{ repository: string; deleteCommand?: string[] } | null}
   * @description
   * The registry repository prerun and postrun images are pushed to, with the user's `docker login`. 
   * 
   * `null` keeps them in the local Docker daemon only: nothing is pushed, and no login is needed.
   *
   * ```ts
   * export default declareConfig({
   *   project: "widgets",
   *   imageStore: { repository: "ghcr.io/acme/thunderjar-images" },
   *   runDataStore: sqliteStore({ path: "./run-data.sqlite" }),
   * });
   * ```
   *
   * With a `deleteCommand`, for a registry such as GitHub's that won't delete through the standard
   * API. `purge image` runs `./scripts/delete-image.sh ghcr.io/acme/thunderjar-images:<tag>`:
   *
   * ```ts
   * export default declareConfig({
   *   project: "widgets",
   *   imageStore: {
   *     repository: "ghcr.io/acme/thunderjar-images",
   *     deleteCommand: ["./scripts/delete-image.sh"],
   *   },
   *   runDataStore: sqliteStore({ path: "./run-data.sqlite" }),
   * });
   * ```
   */
  imageStore: ImageStore | null;
  /**
   * @docs
   * @name runDataStore
   * @type {SqliteStore | PostgresStore}
   * @description
   * Where run results are recorded: `sqliteStore({ path })` for a local file, or
   * `postgresStore({ urlEnv })` for a shared database.
   *
   * ```ts
   * export default declareConfig({
   *   project: "widgets",
   *   imageStore: { repository: "ghcr.io/acme/thunderjar-images" },
   *   runDataStore: postgresStore({ urlEnv: "THUNDERJAR_DB_URL" }),
   * });
   * ```
   */
  runDataStore: RunDataStoreDeclaration;
  /**
   * @docs
   * @name build
   * @type {{ secrets?: { id: string; env: string }[]; ssh?: boolean; concurrency?: number }}
   * @default {}
   * @description
   * Allow additional configuration when building docker images
   *
   * ```ts
   * export default declareConfig({
   *   project: "widgets",
   *   imageStore: null,
   *   runDataStore: sqliteStore({ path: "./run-data.sqlite" }),
   *   build: {
   *     // Exposes $NPM_TOKEN to the build as the secret `npm`, e.g. for a private registry.
   *     secrets: [{ id: "npm", env: "NPM_TOKEN" }],
   *     // Forwards your SSH agent, e.g. to clone a private repository.
   *     ssh: true,
   *     // Builds two prerun images at once.
   *     concurrency: 2,
   *   },
   * });
   * ```
   */
  build?: BuildOptions;
  /**
   * @docs
   * @name runtime
   * @type {{ command: string[]; concurrency?: number; beforeExecution?: string[]; afterExecution?: string[] }}
   * @default the local Docker daemon
   * @description
   * Additional configuration for the building and running of images. 
   * 
   * `command` adds additional CLI arguements to the docker command - useful for running on a remote daemon for example.
   * 
   * 
   *`beforeExecution` and `afterExecution` are commands run once before and once after each
   * execution, e.g. to start and stop the runtime. `thunderjar doctor` checks it.
   *
   * ```ts
   * export default declareConfig({
   *   project: "widgets",
   *   imageStore: { repository: "ghcr.io/acme/thunderjar-images" },
   *   runDataStore: postgresStore({ urlEnv: "THUNDERJAR_DB_URL" }),
   *   runtime: {
   *     // Runs every docker command against the `cloud` context.
   *     command: ["docker", "--context", "cloud"],
   *     // Runs four containers at once.
   *     concurrency: 4,
   *     // Starts the remote machine before an execution, and stops it after.
   *     beforeExecution: ["./scripts/start-runner.sh"],
   *     afterExecution: ["./scripts/stop-runner.sh"],
   *   },
   * });
   * ```
   */
  runtime?: RuntimeConfig;
  /**
   * @docs
   * @name scheduler
   * @type {SchedulerDeclaration}
   * @default pipelinedScheduler, with the runtime's concurrency: each container run starts once its own image is ready
   * @description
   * Decides what `run` does next. Thunderjar calls `schedule(state, actions)` with the execution as
   * it is now, and carries out the actions it returns.
   *
   * - `state`: each pre-run image and container run with its status, from the start. Then each
   *   post-run image and measurement run, once a container run leaves one. Plus `extraState`, values read on a timer.
   * - `actions`: `buildImage`, `startContainerRun`, `pushPostrunImage`, `startMeasurementRun` and
   *   `sleep`, plus `extraActions`, functions of your own.
   *
   * The execution ends once every container run is done, and every post-run image is pushed and
   * every measurement run measured, or has failed.
   *
   * `pipelinedScheduler` is a ready-made one that starts each container run as soon as its own image is ready.
   *
   * ```ts
   * export default declareConfig({
   *   project: "widgets",
   *   imageStore: null,
   *   runDataStore: sqliteStore({ path: "./run-data.sqlite" }),
   *   scheduler: declareScheduler({
   *     extraState: {
   *       // Read every 5 s, and added to `state`.
   *       freeMemoryBytes: { every: 5_000, read: readFreeMemory },
   *     },
   *     extraActions: {
   *       // Added to `actions`.
   *       notify: async (message: string) => postToSlack(message),
   *     },
   *     schedule: (state, actions) => [
   *       ...state.prerunImages.filter((image) => image.status === "not-built").map(actions.buildImage),
   *       state.freeMemoryBytes < 4e9 && actions.notify("Memory is low"),
   *       actions.sleep(5_000),
   *     ],
   *   }),
   * });
   * ```
   */
  scheduler?: AnySchedulerDeclaration;
  /**
   * @docs
   * @name defaultSchedulerSleepMs
   * @type {number}
   * @default 1000
   * @description
   * How long Thunderjar waits between calls to the `scheduler`'s `schedule` when it returns no
   * `sleep`. A change, e.g. a container run finishing, calls it again sooner.
   *
   * ```ts
   * export default declareConfig({
   *   project: "widgets",
   *   imageStore: null,
   *   runDataStore: sqliteStore({ path: "./run-data.sqlite" }),
   *   scheduler: declareScheduler(pipelinedScheduler({ concurrency: 4 })),
   *   defaultSchedulerSleepMs: 2_000,
   * });
   * ```
   */
  defaultSchedulerSleepMs?: number;
};

export function declareConfig(config: ConfigDeclaration): ConfigDeclaration {
  return declared("declareConfig", config);
}
