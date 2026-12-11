/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Model: claude-opus-5-5
 * Session Id: session_01LCLeLiw2YB851n82Y1sd8t
 * Supervising engineer: David Johnston
 *
 *
 * Humans: add your notes here
 *
 *
 */

// Checking out a past container run: its end state, from its postrun image, as a local branch, or
// a shell in that image.
import { loadProjectConfig } from "../../domain/config/projectConfig.ts";
import { findThunderjarRoot } from "../../domain/config/projectFiles.ts";
import { containerRunId, parseContainerRunId, runInExecution } from "../../domain/containerRunId.ts";
import { moduleLogger } from "../../log/logger.ts";
import { DockerContainerError } from "../../services/Docker/dockerCli.ts";
import type { ContainerRunRecord } from "../../services/RunDataStore/RunDataStore.ts";
import type { Services } from "../../services/Services.ts";

const log = moduleLogger("checkout");

/** The container run of `runs` that `id` names, or undefined if none. */
export function findContainerRun(runs: ContainerRunRecord[], id: string): ContainerRunRecord | undefined {
  return runs.find((run) => containerRunId(run) === id);
}

/**
 * The branch a container run is checked out to: `thunderjar/run/<test case>/<execution>/<run>`.
 * `run/` is the kind of branch, as `capture/` is of `thunderjar/capture/<session>`.
 */
export const runBranch = (record: ContainerRunRecord) => `thunderjar/run/${record.testCase}/${record.executionId}/${runInExecution(record)}`;

/** Why `record` can't be checked out, or undefined if it can. */
export function unavailableReason(record: ContainerRunRecord): string | undefined {
  if (record.execution.failedToStart !== undefined || record.execution.abandoned === "beforeStart") return "it never started";
  if (record.execution.abandoned === "running") return "it was abandoned: it has no postrun image";
  if (record.postrunPurge !== undefined) return "its postrun image was purged";
  return undefined;
}

/**
 * Run in a container from a postrun image, in its working directory: commits anything the agent
 * left uncommitted, in a new repository if the workspace isn't one, and writes a bundle of HEAD, the
 * whole end state, to stdout. The container is removed after, so the commit reaches no image.
 */
const BUNDLE_SCRIPT = [
  "set -e",
  `g() { git -c 'safe.directory=*' -c user.name=Thunderjar -c user.email=checkout@thunderjar.invalid "$@"; }`,
  `command -v git >/dev/null || { echo "git isn't installed in the postrun image" >&2; exit 1; }`,
  `if top=$(g rev-parse --show-toplevel 2>/dev/null); then cd "$top"; else g init --quiet; fi`,
  "g add --all",
  `if ! g rev-parse --quiet --verify HEAD >/dev/null || ! g diff --cached --quiet; then g commit --quiet --no-verify --allow-empty -m "Thunderjar: what the agent left uncommitted"; fi`,
  "g bundle create --quiet - HEAD",
].join("\n");

/**
 * A git bundle of `record`'s end state: the agent's commits, and a commit of what it left
 * uncommitted, dated when it ran, so checking it out again makes the same commit. Its postrun image
 * is run through the runtime's Docker, which pulls it if it has to: one recorded by its image store
 * reference may only be there. Throws a DockerContainerError if it can't be run.
 */
export async function endStateBundle({ runtimeDocker }: Pick<Services, "runtimeDocker">, record: ContainerRunRecord): Promise<Uint8Array> {
  return runtimeDocker.pullingMissing().outputOf(record.postrunImage, BUNDLE_SCRIPT, { GIT_AUTHOR_DATE: record.ranAt, GIT_COMMITTER_DATE: record.ranAt });
}

/** Why `branch` couldn't be checked out in the repository at `cwd`. */
export class CheckoutError extends Error {}

/** The repository's git folder, absolute, or undefined if `cwd` isn't in a git repository. */
export async function gitDir({ process }: Pick<Services, "process">, cwd: string): Promise<string | undefined> {
  const result = await process.run(["git", "-C", cwd, "rev-parse", "--absolute-git-dir"]);
  return result.exitCode === 0 ? result.stdout.trim() : undefined;
}

/**
 * Makes `branch` from the HEAD of `bundle`, in the repository at `cwd`, and switches to it. A branch
 * already there at the same commit is switched to; one at another is left, with a CheckoutError.
 */
export async function checkoutBundle(deps: Pick<Services, "process" | "fs" | "random">, cwd: string, bundle: Uint8Array, branch: string): Promise<void> {
  const { process, fs, random } = deps;
  const dir = await gitDir(deps, cwd);
  if (dir === undefined) throw new CheckoutError(`${cwd} isn't in a git repository`);
  const path = `${dir}/thunderjar-checkout-${random.uuid()}.bundle`;
  await fs.write(path, bundle);
  try {
    const git = async (args: string[]) => {
      const result = await process.run(["git", "-C", cwd, ...args]);
      log.debug({ args, exitCode: result.exitCode, stderr: result.stderr }, "git");
      // Git's reason is the last line it wrote.
      if (result.exitCode !== 0) throw new CheckoutError(result.stderr.trim().split("\n").at(-1) || `\`git ${args[0]}\` exited ${result.exitCode}`);
      return result.stdout.trim();
    };
    await git(["fetch", "--quiet", "--no-tags", path, "HEAD"]);
    const commit = await git(["rev-parse", "FETCH_HEAD"]);
    const existing = await process.run(["git", "-C", cwd, "rev-parse", "--quiet", "--verify", `refs/heads/${branch}`]);
    if (existing.exitCode !== 0) await git(["branch", branch, commit]);
    else if (existing.stdout.trim() !== commit) throw new CheckoutError(`branch ${branch} already exists, at another commit`);
    await git(["switch", "--quiet", branch]);
  } finally {
    await fs.remove(path);
  }
}

/**
 * Opens an interactive shell in a container from `record`'s postrun image, in its working
 * directory, removed when the shell ends: bash if it has it, else sh. Through the runtime's
 * Docker, which pulls the image if it has to. Returns the shell's exit code.
 */
export async function openShell({ runtimeDocker }: Pick<Services, "runtimeDocker">, record: ContainerRunRecord): Promise<number> {
  log.info({ image: record.postrunImage, runtime: runtimeDocker.command }, "opening a shell");
  return runtimeDocker.pullingMissing().attach(record.postrunImage, "command -v bash >/dev/null && exec bash || exec sh");
}

export type CheckoutOptions = {
  /** Open a shell in the run's postrun image, instead of making a branch. */
  shell?: boolean;
};

/**
 * Checks out the container run `runId` names, in the project `deps.env.cwd` is in: as a branch,
 * `runBranch`, in the git repository there, or, with `shell`, a shell in its postrun image.
 * Prints the branch, or why it can't be checked out, and returns the exit code: the shell's, with
 * `shell`. Throws a ConfigError if the project's config is wrong.
 */
export async function checkout(
  runId: string,
  { shell = false }: CheckoutOptions,
  deps: Pick<Services, "fs" | "moduleLoader" | "env" | "runDataStore" | "runtimeDocker" | "process" | "random" | "displayer">,
): Promise<number> {
  const cwd = deps.env.cwd;
  const fail = (reason: string) => {
    deps.displayer.printError(`Can't check out ${runId}: ${reason}.`);
    return 1;
  };
  const root = await findThunderjarRoot(deps, cwd);
  const parsed = parseContainerRunId(runId);
  const run = parsed === undefined ? undefined : findContainerRun(await deps.runDataStore.containerRunsOf(parsed.executionId), runId);
  if (run === undefined) {
    return fail("no container run with that ID is recorded. Its ID is `<execution>-h<permutation hash>-i<iteration>`, as `thunderjar show <execution>` lists it");
  }
  const reason = unavailableReason(run);
  if (reason !== undefined) return fail(reason);
  // Through the configured runtime, `runtimeDocker`, so a postrun image on a remote Docker host can be checked out too.
  // The config is loaded here to say what's wrong with it, if anything is.
  await loadProjectConfig(deps, root);
  if (shell) return openShell(deps, run);
  if ((await gitDir(deps, cwd)) === undefined) return fail(`checkout makes a branch in the git repository it's run in, and ${cwd} isn't in one. Use --shell to look inside its postrun image instead`);
  const branch = runBranch(run);
  try {
    await checkoutBundle(deps, cwd, await endStateBundle(deps, run), branch);
  } catch (error) {
    if (!(error instanceof DockerContainerError || error instanceof CheckoutError)) throw error;
    return fail(error.message);
  }
  deps.displayer.print(`Checked out ${branch}`);
  return 0;
}
