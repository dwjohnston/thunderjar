// `codeStateGitCheckout`: a whole code state for a commit, a branch or a tag of a git repository.
//
//   export default declareCodeState(codeStateGitCheckout({ repo, commit: "530f477…" }));
//   export default declareCodeState(codeStateGitCheckout({ repo, branch: "main" }));
//   export default declareCodeState(codeStateGitCheckout({ repo, tag: "v0.4.0" }));
//   export default declareCodeState(codeStateGitCheckout({ repo, tag: "v0.4.0", install: "bun install --frozen-lockfile" }));
//
// A branch or tag is pinned to a commit by `resolve`, with `git ls-remote` on the host, so the
// Dockerfile names a SHA: a moved branch changes the hash, and a stale image is never reused. The
// run records the commit. The commit is fetched directly, not cloned with its branch, so a commit
// that no branch holds any more (squash-merged) still works, on hosts that allow it (GitHub does).
// By default only that commit is fetched, and .thunderjar/ is removed, so the agent can't read
// the experiment from the clone: `noHistory: false` and `removeThunderjar: false` turn those off.
import { type CodeStateDeclaration } from "../domain/declarations.ts";
import { declareCodeState } from "./declarations.ts";

/** A bare `ref` string would be ambiguous (`abc123` could be a branch), so there are three keys, one at a time. */
/**
 * @docs
 * @kind preset
 * @name codeStateGitCheckout
 * @section declareCodeState
 * @description
 * A whole code state from a git repository, at a commit, a branch or a tag. Give exactly one of
 * `commit`, `branch` or `tag`.
 *
 * ```ts
 * import { codeStateGitCheckout, declareCodeState } from "thunderjar";
 *
 * export default declareCodeState(
 *   codeStateGitCheckout({
 *     repo: "https://github.com/acme/widgets.git",
 *     tag: "thunderjar/codestate/before-is-prime",
 *     install: "bun install --frozen-lockfile",
 *   }),
 * );
 * ```
 *
 * A branch or tag is looked up on the host, with `git ls-remote`, before the build, so the
 * Dockerfile names the commit's SHA. A moved branch changes the code state's hash, so a stale image
 * is never reused, and each run records the commit it ran on.
 */
export type CodeStateGitCheckoutConfig = {
  /**
   * @docs
   * @name repo
   * @type {string}
   * @description
   * The repository to clone, e.g. `https://github.com/acme/widgets.git`. The build clones it, so a
   * private one needs `build.secrets` or `build.ssh` in `thunderjar.config.ts`.
   */
  repo: string;
  /**
   * @docs
   * @name install
   * @type {string}
   * @description
   * A command run in `/workspace` after the checkout, e.g. `bun install --frozen-lockfile`, as its
   * own image layer.
   */
  install?: string;
  /**
   * @docs
   * @name noHistory
   * @type {boolean}
   * @description
   * Default `true`: fetch only the commit, with `--depth 1`, so the agent can't read other
   * branches or later commits from the clone. `false` clones the whole repository.
   */
  noHistory?: boolean;
  /**
   * @docs
   * @name removeThunderjar
   * @type {boolean}
   * @description
   * Default `true`: remove `.thunderjar/`, if the commit has one, and commit its removal, so the
   * agent can't read the experiment's tasks and measurements. `false` keeps it.
   */
  removeThunderjar?: boolean;
} & (
  /**
   * @docs
   * @name commit
   * @type {string}
   * @description
   * The commit's SHA. Fetched directly, so a commit no branch holds any more, e.g. after a squash
   * merge, still works, on hosts that allow it (GitHub does).
   */
  | { commit: string; branch?: never; tag?: never }
  /**
   * @docs
   * @name branch
   * @type {string}
   * @description
   * A branch, e.g. `main`: its latest commit, looked up again on each `plan`, `run` or `build`.
   */
  | { branch: string; commit?: never; tag?: never }
  /**
   * @docs
   * @name tag
   * @type {string}
   * @description
   * A tag, e.g. `thunderjar/codestate/before-is-prime`. An annotated tag gives the commit it
   * points to.
   */
  | { tag: string; commit?: never; branch?: never }
);

/** The commit a branch or tag names, or the commit itself. */
export async function resolveGitCheckout(config: CodeStateGitCheckoutConfig, ctx: { exec(command: string): Promise<string> }): Promise<string> {
  if (config.commit !== undefined) return config.commit;
  // Tags are peeled (^{}), so an annotated tag gives its commit, not its own object.
  const refs = config.branch !== undefined ? [`refs/heads/${config.branch}`] : [`refs/tags/${config.tag}`, `refs/tags/${config.tag}^{}`];
  const lines = (await ctx.exec(`git ls-remote --exit-code ${config.repo} ${refs.map((ref) => `'${ref}'`).join(" ")}`)).split("\n");
  const line = lines.find((l) => l.endsWith("^{}")) ?? lines[0]!;
  return line.split("\t")[0]!;
}

export function codeStateGitCheckout(config: CodeStateGitCheckoutConfig): CodeStateDeclaration<CodeStateGitCheckoutConfig, string> {
  return declareCodeState<CodeStateGitCheckoutConfig, string>({
    config,
    resolve: resolveGitCheckout,
    applyParameter: (config, ctx) => {
      const git = "git -C /workspace";
      const steps = [
        ...(config.noHistory === false
          ? [`git clone --quiet ${config.repo} /workspace`, `${git} fetch --quiet origin ${ctx.resolved}`]
          : ["git init --quiet /workspace", `${git} remote add origin ${config.repo}`, `${git} fetch --quiet --depth 1 origin ${ctx.resolved}`]),
        `${git} checkout --quiet --detach ${ctx.resolved}`,
        `${git} remote remove origin`,
        ...(config.removeThunderjar === false
          ? []
          : [
              `if [ -e /workspace/.thunderjar ]; then ${git} rm -r --quiet .thunderjar`,
              `${git} -c user.name=thunderjar -c user.email=thunderjar@localhost commit --quiet -m "Remove .thunderjar"; fi`,
            ]),
      ];
      return `RUN ${steps.join(" \\\n  && ")}${config.install !== undefined ? `\nRUN ${config.install}` : ""}`;
    },
  });
}
