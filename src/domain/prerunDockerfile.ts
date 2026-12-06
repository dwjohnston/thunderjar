// A permutation's prerun Dockerfile: each parameter's `applyParameter(config, ctx)` fragment, in
// the order the image is built in:
//
//   base image fragment        must start with FROM
//   WORKDIR /workspace         Thunderjar's
//   code state fragment        gets the codebase into /workspace, e.g. by cloning it at a commit
//   prompt set fragment        puts its prompt files in /workspace
//   start tag                  tags the starting commit as refs/thunderjar/start, if /workspace is a git repository
//   harness fragment           installs the agent, and writes /thunderjar/thunderjar-run.sh and
//                              /thunderjar/model.txt; ctx.version and ctx.modelId are the pair's
//   initial prompt fragment    writes /thunderjar/prompt.txt; may set WORKDIR, for where the agent runs
//
// Running an iteration is then `sh /thunderjar/thunderjar-run.sh`: see src/api/files.ts. It runs
// in the image's working directory, so the last WORKDIR of the fragments is where the agent works.
//
// The build context is a folder Thunderjar assembles for the image. Each folder parameter's
// `files/` folder is copied into it at its `ctx.dir`, `PARAMETER_DIRS[role]`, named by role rather
// than by parameter, so the Dockerfile depends on what a parameter contains, never on its name:
// the same as its hash. A fragment may only use its own: naming another's is a config error.
import type {
  ApplyParameterCtx,
  BaseImageDeclaration,
  CodeStateDeclaration,
  FragmentCtx,
  HarnessApplyCtx,
  HarnessDeclaration,
  SettingValue,
  InitialPromptDeclaration,
  PromptSetDeclaration,
} from "../export/declarations.ts";
import { type Problem, problemsError } from "./config/loader.ts";

/** The parameters copied into the build context as folders. */
export type FolderRole = "baseImage" | "codeState" | "promptSet" | "harness";

/** Each folder parameter's `ctx.dir`, relative to the build context: where its `files/` folder is copied. */
export const PARAMETER_DIRS: Record<FolderRole, string> = {
  baseImage: "parameters/baseImage",
  codeState: "parameters/codeState",
  promptSet: "parameters/promptSet",
  harness: "parameters/harness",
};

const ROLE_NAMES: Record<FolderRole, string> = {
  baseImage: "base image",
  codeState: "code state",
  promptSet: "prompt set",
  harness: "harness",
};

/** The other parameters' folders in the build context that `fragment`, of `role`'s, names. */
const trespasses = (role: string, fragment: string): FolderRole[] =>
  (Object.keys(PARAMETER_DIRS) as FolderRole[]).filter(
    (other) => other !== role && new RegExp(`(^|[^\\w/.]|\\./)${PARAMETER_DIRS[other]}(?![\\w-])`).test(fragment),
  );

/** One parameter's declaration, and the file it came from, relative to `.thunderjar/`, for messages. */
export type Loaded<D> = { file: string; declaration: D };

/** What a permutation's prerun Dockerfile is rendered from. */
export type PrerunParameters = {
  baseImage: Loaded<BaseImageDeclaration>;
  codeState: Loaded<CodeStateDeclaration>;
  promptSet: Loaded<PromptSetDeclaration>;
  harness: Loaded<HarnessDeclaration>;
  initialPrompt: Loaded<InitialPromptDeclaration>;
  /** The pair's model ID, for the harness's fragment. */
  modelId: string;
  /** The model's settings, for the harness's fragment. None if absent. */
  model?: Record<string, SettingValue>;
};

/** The ctx `applyParameter` gets, by parameter. */
export type Ctxs = {
  baseImage: ApplyParameterCtx;
  codeState: ApplyParameterCtx;
  promptSet: ApplyParameterCtx;
  harness: HarnessApplyCtx;
  initialPrompt: FragmentCtx;
};

export type Role = keyof Ctxs;

/**
 * The fragment of `role`'s parameter, declared in `file`, rendered with `ctx`, and trimmed. A
 * parameter with no `applyParameter` renders "". Undefined, after adding to `problems`, if its
 * fragment is missing where required, isn't a string, throws, names another parameter's folder in
 * the build context, or, for the base image, doesn't start with `FROM`.
 */
export function renderFragment<R extends Role>(
  role: R,
  { file, declaration }: Loaded<{ config?: unknown; applyParameter?: unknown }>,
  ctx: Ctxs[R],
  problems: Problem[],
): string | undefined {
  const problem = (message: string) => problems.push({ file, field: "applyParameter", message });
  const applyParameter = declaration.applyParameter as ((config: unknown, ctx: Ctxs[R]) => unknown) | undefined;
  if (!applyParameter) {
    if (role !== "baseImage") return "";
    problem("is missing. A base image's fragment provides the FROM.");
    return undefined;
  }
  let result: unknown;
  try {
    result = applyParameter(declaration.config, ctx);
  } catch (error) {
    problem(`threw: ${error instanceof Error ? error.message : String(error)}`);
    return undefined;
  }
  if (typeof result !== "string") {
    problem(`must return a Dockerfile fragment, a string, got ${typeof result}.`);
    return undefined;
  }
  if (role === "baseImage" && !/^FROM\s/i.test(result.trim())) {
    problem(`must return a fragment that starts with FROM, got ${JSON.stringify(result.trim().split("\n")[0])}.`);
    return undefined;
  }
  const others = trespasses(role, result);
  if (others.length > 0) {
    const named = others.map((other) => `the ${ROLE_NAMES[other]}'s, ${PARAMETER_DIRS[other]}`).join(", and ");
    problem(`uses another parameter's folder in the build context: ${named}. A fragment can only use its own files/, through ctx.dir.`);
    return undefined;
  }
  return result.trim();
}

/** Tags the workspace's starting commit, for measurements to compare against. Does nothing outside a git repository. */
const START_TAG = "RUN if git -C /workspace rev-parse --git-dir >/dev/null 2>&1; then git -C /workspace update-ref refs/thunderjar/start HEAD; fi";

/** The prerun Dockerfile of a permutation's fragments, each already rendered, in build order. An empty one adds no line. */
export function joinFragments(fragments: Record<Role, string>): string {
  const steps = [fragments.baseImage, "WORKDIR /workspace", fragments.codeState, fragments.promptSet, START_TAG, fragments.harness, fragments.initialPrompt];
  return `${steps.filter((step) => step !== "").join("\n")}\n`;
}

/**
 * The prerun Dockerfile for `parameters`. Throws a ConfigError naming each declaration whose
 * fragment `renderFragment` finds wrong.
 */
export function renderPrerun(parameters: PrerunParameters): string {
  const problems: Problem[] = [];
  const fragments = {
    baseImage: renderFragment("baseImage", parameters.baseImage, { dir: PARAMETER_DIRS.baseImage }, problems),
    codeState: renderFragment("codeState", parameters.codeState, { dir: PARAMETER_DIRS.codeState }, problems),
    promptSet: renderFragment("promptSet", parameters.promptSet, { dir: PARAMETER_DIRS.promptSet }, problems),
    harness: renderFragment("harness", parameters.harness, { dir: PARAMETER_DIRS.harness, version: parameters.harness.declaration.version, modelId: parameters.modelId, model: parameters.model ?? {} }, problems),
    initialPrompt: renderFragment("initialPrompt", parameters.initialPrompt, {}, problems),
  };
  if (problems.length > 0) throw problemsError(problems);
  return joinFragments(fragments as Record<Role, string>);
}
