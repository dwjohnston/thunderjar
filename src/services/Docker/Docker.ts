// What Thunderjar asks of Docker: one interface, `DockerService`, the shapes its methods take and
// return, and `createDockerService`, which builds the real one, on the `docker` CLI.
//
// - There are two, built in src/main.ts: `hostDocker` and `runtimeDocker` (see src/cli/HUMANS.md).
//   Each is bound to its runtime when it's built: nothing passes one per call.
// - Code outside src/services takes a `DockerService` as a dependency, and calls its methods. It
//   imports only types, and the error classes in dockerCli.ts and registry.ts, from this folder.
// - The real one's methods are the functions in dockerCli.ts, shellSession.ts and registry.ts.
// - FakeDockerService.ts is the same interface in memory, for tests.
// - FakeDocker.ts fakes only `ContainerRuns`, the `docker run` processes under `run`, so the real
//   `runContainer`'s timeouts can be tested on a fake clock.

import type { Clock } from "../Clock/Clock.ts";
import type { Env } from "../Env/Env.ts";
import type { Fs } from "../Fs/Fs.ts";
import type { Http } from "../Http/Http.ts";
import type { Process } from "../Process/Process.ts";
import {
  attach,
  buildImage,
  checkLogin,
  commitContainer,
  containerRuns,
  diskUsage,
  type DockerCli,
  imagesIn,
  inRegistry,
  outputOf,
  pullImage,
  pushImage,
  readContainerFile,
  removeContainer,
  removeContainersNamed,
  removeImage,
  runContainer,
  startTimeoutSeconds,
} from "./dockerCli.ts";
import { dockerCredentials, registryClient } from "./registry.ts";
import { openShellSession } from "./shellSession.ts";

/**
 * Where a DockerService's commands go: the command put in front of each `docker` subcommand, e.g.
 * `["docker"]`, or `["docker", "--context", "cloud"]`, and whether a container may be started from
 * an image the daemon has to pull. The daemon on this machine never pulls: its images are built
 * here. A remote one pulls them from the image store.
 */
export type DockerRuntime = { command: string[]; pull: "never" | "missing" };

/** A `docker run` process started by `ContainerRuns.spawnRun`. */
export type ContainerProcess = {
  /** Resolves once the start marker is seen on its stdout. Never resolves if it isn't. */
  started: Promise<void>;
  /** Its exit code. */
  exited: Promise<number>;
  /** Its stderr, once it's done writing it. */
  stderr: Promise<string>;
  /** SIGKILLs the `docker run` process, not the container. */
  kill(): void;
};

/** What `build` is given: the build's secrets, by the variables they're read from, and whether it gets the SSH agent. */
export type ImageBuildOptions = { secrets?: { id: string; env: string }[]; ssh?: boolean };

/** How removing one image from a daemon went: removed, already gone, or failed, with Docker's reason. */
export type ImageRemoval = { outcome: "deleted" | "absent" } | { outcome: "failed"; reason: string };

/** How a container run by `run` stopped. */
export type ContainerStop =
  | { outcome: "exited" }
  | { outcome: "timedOut"; /** Epoch ms, when it was killed. */ killedAt: number }
  | {
      /** It never started: `docker run` failed, or gave no sign of starting in time, before its script did. */
      outcome: "notStarted";
      reason: string;
      /** Epoch ms, when `docker run` was started, and when it was given up on. */
      spawnedAt: number;
      gaveUpAt: number;
    };

/** What `run` is given, besides the image, the container's name and its script. See `runContainer` in dockerCli.ts. */
export type RunContainerOptions = {
  env?: string[];
  runOptions?: string[];
  setEnv?: Record<string, string>;
  secretEnv?: string[];
  timeoutSeconds?: number;
  startMarker?: string;
};

export type ExecResult = { stdout: string; stderr: string; exitCode: number };

/** A shell session in a running container. */
export type ShellSession = {
  /** The image's working directory, where each command runs. */
  workdir: string;
  /** Runs `command` with `sh`, with `stdin` as its input, after any command already sent. Throws a DockerContainerError if the session has ended. */
  run(command: string, stdin?: string): Promise<ExecResult>;
  /** Ends the session: its container is removed. */
  close(): Promise<void>;
};

/** How deleting one image from its registry went: deleted, already gone, or refused by the registry, with its reason. */
export type RegistryDelete = { outcome: "deleted" | "absent" } | { outcome: "refused"; reason: string };

/** The steps `run` is made of: what it spawns, kills and removes. A test passes a FakeDocker for them, under the real `runContainer`. */
export type ContainerRuns = {
  /** Starts `docker run` with `args`, the container's name among them. */
  spawnRun(args: string[], startMarker?: string): ContainerProcess;
  /** `docker kill`s the container `name`. */
  killContainer(name: string): Promise<void>;
  /** `docker rm --force`s the container `name`. */
  removeContainer(name: string): Promise<void>;
};

/**
 * Everything Thunderjar asks of Docker, of one daemon: its runtime is bound when the service is
 * built. See the function behind each method, in dockerCli.ts, shellSession.ts and registry.ts,
 * for what it does and throws.
 *
 * Methods that pass variables by name, `-e NAME` (`run`, `openShellSession`, and `build`'s
 * secrets), have Docker copy their values from the `Env` the service was built with.
 */
export interface DockerService {
  /** The command it runs Docker with, e.g. `["docker"]`: for messages and logs only. */
  readonly command: readonly string[];

  // Images

  /** Builds the Dockerfile in `contextDir`, tagged `image`. Throws a DockerBuildError. */
  build(contextDir: string, image: string, options?: ImageBuildOptions): Promise<void>;
  /** The tagged images in `repository`, as `<repository>:<tag>`. Throws a DockerUnavailableError. */
  imagesIn(repository: string): Promise<Set<string>>;
  /** Removes the tag `image` from the daemon, not forced. */
  removeImage(image: string): Promise<ImageRemoval>;

  // Registries. Ask the host's: it has the user's `docker login`.

  /** Checks Docker holds a valid login for the registry `host`. Throws a DockerLoginError, or a DockerUnavailableError. */
  checkLogin(host: string): Promise<void>;
  /** Tags `image` as `reference`, and pushes it. `signal` cancels the push. Throws a DockerPushError. */
  push(image: string, reference: string, signal?: AbortSignal): Promise<void>;
  /** Pulls `reference` into the daemon. Throws a DockerPullError. */
  pull(reference: string): Promise<void>;
  /** Whether its registry has `reference`. False if it can't tell. */
  inRegistry(reference: string): Promise<boolean>;
  /** Deletes `reference`, `<repository>:<tag>`, from its registry, through the registry's API. Throws a RegistryError. */
  deleteFromRegistry(reference: string): Promise<RegistryDelete>;
  /** Every tag of `repository` in its registry, as `<repository>:<tag>`; none if it doesn't exist. Throws a RegistryError. */
  registryTags(repository: string): Promise<string[]>;

  // Containers

  /** Runs `script` in a new container `name` from `image`, until it stops or times out, and leaves the container. Throws a DockerContainerError. */
  run(image: string, name: string, script: string, options?: RunContainerOptions): Promise<ContainerStop>;
  /** Commits the stopped container `name` into `image`, with the entrypoint, command and environment of the image `like`, then `kept`'s variables. */
  commit(name: string, image: string, like: string, kept?: Record<string, string>): Promise<void>;
  /** Removes the container `name`, stopped or not. */
  removeContainer(name: string): Promise<void>;
  /** Removes every container whose name starts with `prefix`, and returns their names. */
  removeContainersNamed(prefix: string): Promise<string[]>;
  /** The text of the file at `path` in the container `name`, or undefined if there's none. */
  readFile(name: string, path: string): Promise<string | undefined>;
  /** Runs `script` in a new container from `image`, removed after, and returns its stdout. `setEnv`'s variables are set in it. Throws a DockerContainerError. */
  outputOf(image: string, script: string, setEnv?: Record<string, string>): Promise<Uint8Array>;

  // Interactive

  /** Starts the container `name` from `image`, running a shell session: each command sent is one round trip. */
  openShellSession(image: string, name: string, env?: string[]): Promise<ShellSession>;
  /** Runs `script` in a new container from `image`, removed after, on the user's terminal, and returns its exit code. */
  attach(image: string, script: string): Promise<number>;

  // Daemon

  /** How much disk Docker uses: a line per kind. */
  diskUsage(): Promise<string[]>;
  /** The same daemon, but a container may be started from an image it has to pull: for a postrun image that may only be in the image store. */
  pullingMissing(): DockerService;
}

/** The services the real DockerService uses beside Docker itself. */
export type DockerDeps = {
  /** The variables `docker` is run with, and the ones that tune it, e.g. THUNDERJAR_START_TIMEOUT_SECONDS. */
  env: Env;
  /** Its timeouts, and the times in its logs. */
  clock: Clock;
  /** Registries' HTTP API. */
  http: Http;
  /** The user's Docker config, for their registry logins. */
  fs: Fs;
  /** Docker's credential helpers. */
  process: Process;
};

/** Docker reached by running `runtime`'s command. Built only at an entry point. */
export function createDockerService(runtime: DockerRuntime, deps: DockerDeps): DockerService {
  const { env, clock, http } = deps;
  const cli: DockerCli = { runtime, env, clock };
  const registry = registryClient(http, (host) => dockerCredentials(deps, host));
  return {
    command: runtime.command,
    build: (contextDir, image, options) => buildImage(cli, contextDir, image, options),
    imagesIn: (repository) => imagesIn(cli, repository),
    removeImage: (image) => removeImage(cli, image),
    checkLogin: (host) => checkLogin(cli, host),
    push: (image, reference, signal) => pushImage(cli, image, reference, signal),
    pull: (reference) => pullImage(cli, reference),
    inRegistry: (reference) => inRegistry(cli, reference),
    deleteFromRegistry: (reference) => registry.deleteImage(reference),
    registryTags: (repository) => registry.tagsOf(repository),
    run: (image, name, script, options) =>
      runContainer(image, name, script, { ...options, runtime, clock, docker: containerRuns(cli), startTimeoutSeconds: startTimeoutSeconds(env) }),
    commit: (name, image, like, kept) => commitContainer(cli, name, image, like, kept),
    removeContainer: (name) => removeContainer(cli, name),
    removeContainersNamed: (prefix) => removeContainersNamed(cli, prefix),
    readFile: (name, path) => readContainerFile(cli, name, path),
    outputOf: (image, script, setEnv) => outputOf(cli, image, script, setEnv),
    openShellSession: (image, name, variables) => openShellSession(cli, image, name, variables),
    attach: (image, script) => attach(cli, image, script),
    diskUsage: () => diskUsage(cli),
    pullingMissing: () => createDockerService({ ...runtime, pull: "missing" }, deps),
  };
}
