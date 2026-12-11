// 🤖 This file was created with AI. Humans: add your notes here.
//
// `promptSetGitCheckout`: the prompt files of a git repository at a commit, a branch or a tag, put
// over the code state in place of its own.
//
//   export default declarePromptSet(promptSetGitCheckout({ repo, tag: "thunderjar/promptset/skills-v2" }));
//
// The ref is pinned to a commit by `resolve`, as for `codeStateGitCheckout`, so a moved branch
// changes the hash and a stale image is never reused.
import { resolveGitCheckout } from "./codeStateGitCheckout.ts";
import { type PromptSetDeclaration } from "../domain/declarations.ts";
import { declarePromptSet } from "./declarations.ts";

/**
 * The paths that are prompt files, as an extended regex over paths from the repository's root.
 *
 * - `AGENTS.md` and `CLAUDE.md`, in any folder.
 * - `.claude/`, `.agents/` and `.opencode/`, in any folder.
 * - Copilot's `.github/copilot-instructions.md`, and its `instructions/`, `prompts/`, `agents/`,
 *   `chatmodes/` and `skills/` folders. Not the rest of `.github/`, e.g. workflows.
 */
export const PROMPT_FILE_PATTERN =
  "(^|/)(AGENTS|CLAUDE)\\.md$|(^|/)\\.(claude|agents|opencode)/|^\\.github/(copilot-instructions\\.md$|(instructions|prompts|agents|chatmodes|skills)/)";

/**
 * @docs
 * @kind preset
 * @name promptSetGitCheckout
 * @section declarePromptSet
 * @description
 * The prompt files of a git repository at a commit, a branch or a tag, in place of the code
 * state's own. Give exactly one of `commit`, `branch` or `tag`.
 *
 * ```ts
 * import { declarePromptSet, promptSetGitCheckout } from "thunderjar";
 *
 * export default declarePromptSet(
 *   promptSetGitCheckout({
 *     repo: "https://github.com/acme/widgets.git",
 *     tag: "thunderjar/promptset/skills-v2",
 *   }),
 * );
 * ```
 *
 * The prompt files are every `AGENTS.md` and `CLAUDE.md`, every `.claude/`, `.agents/` and
 * `.opencode/` folder, and Copilot's files in `.github/`: `copilot-instructions.md`,
 * `instructions/`, `prompts/`, `agents/`, `chatmodes/` and `skills/`.
 *
 * The code state's own prompt files are removed first, so a file the ref doesn't have is gone. The
 * change is committed, so the agent's changes can be told apart from it.
 *
 * A branch or tag is looked up on the host, with `git ls-remote`, before the build, as for
 * `codeStateGitCheckout`.
 */
export type PromptSetGitCheckoutConfig = {
  /**
   * @docs
   * @name repo
   * @type {string}
   * @description
   * The repository to fetch the prompt files from, e.g. `https://github.com/acme/widgets.git`. It
   * needn't be the code state's. A private one needs `build.secrets` or `build.ssh` in
   * `thunderjar.config.ts`.
   */
  repo: string;
} & (
  /** @docs @name commit @type {string} @description The commit's SHA. */
  | { commit: string; branch?: never; tag?: never }
  /** @docs @name branch @type {string} @description A branch, e.g. `main`: its latest commit, looked up again on each `plan`, `run` or `build`. */
  | { branch: string; commit?: never; tag?: never }
  /** @docs @name tag @type {string} @description A tag, e.g. `thunderjar/promptset/skills-v2`. */
  | { tag: string; commit?: never; branch?: never }
);

/** The shell that swaps `workspace`'s prompt files for those of `commit`. Exported to be run in a test. */
export function promptSetGitCheckoutScript(repo: string, commit: string, workspace = "/workspace"): string {
  const old = "/tmp/thunderjar-promptset-old";
  const next = "/tmp/thunderjar-promptset-new";
  // `git` lists paths one a line; quotePath off keeps non-ASCII names unquoted, and literal
  // pathspecs keep a `*` in a name from matching others.
  return `cd ${workspace} \\
  && git fetch --quiet ${repo} ${commit} \\
  && { git -c core.quotePath=false ls-files | grep -E '${PROMPT_FILE_PATTERN}' || true; } > ${old} \\
  && { git -c core.quotePath=false ls-tree -r --name-only ${commit} | grep -E '${PROMPT_FILE_PATTERN}' || true; } > ${next} \\
  && if [ -s ${old} ]; then git --literal-pathspecs rm --quiet --pathspec-from-file=${old}; fi \\
  && if [ -s ${next} ]; then git --literal-pathspecs checkout --quiet ${commit} --pathspec-from-file=${next}; fi \\
  && rm ${old} ${next} \\
  && git add -A \\
  && git commit --quiet --allow-empty -m "Thunderjar: apply promptSet"`;
}

export function promptSetGitCheckout(config: PromptSetGitCheckoutConfig): PromptSetDeclaration<PromptSetGitCheckoutConfig, string> {
  return declarePromptSet<PromptSetGitCheckoutConfig, string>({
    config,
    resolve: resolveGitCheckout,
    applyParameter: (config, ctx) => `RUN ${promptSetGitCheckoutScript(config.repo, ctx.resolved)}`,
  });
}
