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

// The real DockerService, for a test that runs it over a stand-in for the `docker` CLI, e.g. the
// fake Docker in fakeDocker.ts, or over Docker itself.
import { createClockService } from "../../Clock/Clock.ts";
import { createFsService } from "../../Fs/Fs.ts";
import { createHttpService } from "../../Http/Http.ts";
import { createProcessService } from "../../Process/Process.ts";
import { createDockerService, type DockerDeps, type DockerRuntime, type DockerService } from "../Docker.ts";

/** A folder for a test's files, outside the repository. The test removes what it makes there. */
export const TEST_TMP = (Bun.env.TMPDIR || "/tmp").replace(/(.)\/+$/, "$1");

/** What the real DockerService is built with, its variables this process's and then `variables`. */
export const realDockerDeps = (variables: Record<string, string> = {}): DockerDeps => ({
  env: { cwd: TEST_TMP, variables: { ...Bun.env, ...variables } },
  clock: createClockService(),
  http: createHttpService(),
  fs: createFsService(),
  process: createProcessService(),
});

/**
 * The real DockerService, run with this process's variables and then `variables`. Its command is
 * `runtime`'s, or else the executable `variables` names in THUNDERJAR_DOCKER, as a `fakeDocker()`'s
 * `env` does, or else `docker`.
 */
export function dockerOver(variables: Record<string, string> = {}, runtime: Partial<DockerRuntime> = {}): DockerService {
  return createDockerService({ command: [variables.THUNDERJAR_DOCKER || "docker"], pull: "never", ...runtime }, realDockerDeps(variables));
}
