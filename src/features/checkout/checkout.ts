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
import { moduleLogger } from "../../log/logger.ts";
import type { ContainerRunRecord } from "../../services/RunDataStore/RunDataStore.ts";
import type { Services } from "../../services/Services.ts";

import { containerRunId, runInExecution } from "../../domain/containerRunId.ts";

export { containerRunId, parseContainerRunId } from "../../domain/containerRunId.ts";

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
