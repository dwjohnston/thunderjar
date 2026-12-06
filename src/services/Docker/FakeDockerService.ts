/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Model: claude-opus-5-5
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

// A DockerService that runs nothing: it keeps the images it's told it has, and a list of what it
// was asked to do, and each container run, and each command in a shell session, does what a test
// scripts for it.
import { DockerPushError } from "./dockerCli.ts";
import type { Clock } from "../Clock/Clock.ts";
import type { ContainerStop, DockerService, ExecResult, ImageRemoval, RegistryDelete, RunContainerOptions, ShellSession } from "./Docker.ts";

/** What a scripted container run is given. */
export type FakeRunContext = { image: string; name: string; script: string; options: RunContainerOptions; clock: Clock };

/** How a scripted container run went: how it stopped, `exited` by default, and the files it left, by path. */
export type FakeRun = { stop?: ContainerStop; files?: Record<string, string> };

export type FakeRunScript = (context: FakeRunContext) => FakeRun | Promise<FakeRun>;

/** What a scripted push does before it finishes: e.g. wait, so a test can cancel it. */
export type FakePushScript = (reference: string) => void | Promise<void>;

/** One command sent to a shell session: what it's of, and what was sent. */
export type FakeShellCommand = { image: string; name: string; command: string; stdin: string };

/** What a scripted shell command gives: the parts of its result that aren't empty, or 0. Undefined leaves it to the next script. */
export type FakeShellScript = (sent: FakeShellCommand) => Partial<ExecResult> | undefined | Promise<Partial<ExecResult> | undefined>;

type Method = keyof Omit<DockerService, "command">;

/** What the methods a test can give the next answer of return. */
type Answers = {
  removeImage: ImageRemoval;
  inRegistry: boolean;
  deleteFromRegistry: RegistryDelete;
  registryTags: string[];
  outputOf: Uint8Array;
  attach: number;
  diskUsage: string[];
};

/** Where the timed run records how the container run went. */
const RUN_PATH = "/thunderjar/run.json";

export class FakeDockerService implements DockerService {
  readonly command = ["fake-docker"];
  /** What it was asked to do, in order, e.g. `build thunderjar-prerun:abc`, `push <image> <reference>`. */
  readonly calls: string[] = [];
  /** The images in this daemon, as `<repository>:<tag>`. */
  readonly images = new Set<string>();
  private readonly scripts: [string, FakeRunScript][] = [];
  private pushScript: FakePushScript | undefined;
  /** By name, how to stop each container whose run hasn't returned yet. */
  private readonly running = new Map<string, () => void>();
  private readonly failures = new Map<Method, unknown[]>();
  private readonly answers = new Map<keyof Answers, unknown[]>();
  private readonly files = new Map<string, Record<string, string>>();
  private readonly shellScripts: FakeShellScript[] = [];
  /** The working directory each shell session starts in. */
  shellWorkdir = "/workspace";
  /** The variables each shell session was given by name, by its container's name. */
  readonly shellEnv = new Map<string, string[]>();
  /** What `outputOf` and `attach` were asked to run, in order. */
  readonly scriptsRun: { method: "outputOf" | "attach"; image: string; script: string; setEnv?: Record<string, string> }[] = [];
  /** The folder each build was given as its context, by image. */
  readonly buildContexts = new Map<string, string>();
  /** The containers of the shell sessions that were closed, in order. */
  readonly closedSessions: string[] = [];

  /**
   * `registry` is the references the image store has: pass the same set to the host's and the
   * runtime's, as they see the same registry.
   */
  constructor(
    private readonly clock: Clock,
    readonly registry: Set<string> = new Set(),
  ) {}

  /** Runs `script` for each container whose name ends in `suffix`. Without one, a run exits 0 at once, leaving its RUN_PATH. */
  onRun(suffix: string, script: FakeRunScript): this {
    this.scripts.push([suffix, script]);
    return this;
  }

  /** Runs `script` in each push before it finishes. A push whose signal aborts first throws, as cancelled. */
  onPush(script: FakePushScript): this {
    this.pushScript = script;
    return this;
  }

  /** Makes the next call of `method` throw `error`. */
  failNext(method: Method, error: unknown): this {
    this.failures.set(method, [...(this.failures.get(method) ?? []), error]);
    return this;
  }

  /** Makes the next call of `method` return `answer`, in place of what it would work out. */
  answerNext<M extends keyof Answers>(method: M, answer: Answers[M]): this {
    this.answers.set(method, [...(this.answers.get(method) ?? []), answer]);
    return this;
  }

  /** Runs `script` for each command sent to a shell session. The first script to give a result answers; with none, a command exits 0, with no output. */
  onShell(script: FakeShellScript): this {
    this.shellScripts.push(script);
    return this;
  }

  private answer<M extends keyof Answers>(method: M): Answers[M] | undefined {
    return this.answers.get(method)?.shift() as Answers[M] | undefined;
  }

  private called(method: Method, ...what: string[]): void {
    this.calls.push([method, ...what].join(" "));
    const error = this.failures.get(method)?.shift();
    if (error !== undefined) throw error;
  }

  async build(contextDir: string, image: string): Promise<void> {
    this.buildContexts.set(image, contextDir);
    this.called("build", image);
    this.images.add(image);
  }

  async imagesIn(repository: string): Promise<Set<string>> {
    this.called("imagesIn", repository);
    return new Set([...this.images].filter((image) => image.startsWith(`${repository}:`)));
  }

  async removeImage(image: string): Promise<ImageRemoval> {
    this.called("removeImage", image);
    return this.answer("removeImage") ?? { outcome: this.images.delete(image) ? "deleted" : "absent" };
  }

  async checkLogin(host: string): Promise<void> {
    this.called("checkLogin", host);
  }

  async push(image: string, reference: string, signal?: AbortSignal): Promise<void> {
    this.called("push", image, reference);
    const cancelled = () => new DockerPushError("cancelled", reference);
    if (signal?.aborted) throw cancelled();
    if (this.pushScript !== undefined) {
      const aborted = Promise.withResolvers<never>();
      const abort = () => aborted.reject(cancelled());
      signal?.addEventListener("abort", abort);
      try {
        await Promise.race([this.pushScript(reference), aborted.promise]);
      } finally {
        signal?.removeEventListener("abort", abort);
      }
    }
    this.images.add(reference);
    this.registry.add(reference);
  }

  async pull(reference: string): Promise<void> {
    this.called("pull", reference);
    this.images.add(reference);
  }

  async inRegistry(reference: string): Promise<boolean> {
    this.called("inRegistry", reference);
    return this.answer("inRegistry") ?? this.registry.has(reference);
  }

  async deleteFromRegistry(reference: string): Promise<RegistryDelete> {
    this.called("deleteFromRegistry", reference);
    return this.answer("deleteFromRegistry") ?? { outcome: this.registry.delete(reference) ? "deleted" : "absent" };
  }

  async registryTags(repository: string): Promise<string[]> {
    this.called("registryTags", repository);
    return this.answer("registryTags") ?? [...this.registry].filter((reference) => reference.startsWith(`${repository}:`)).sort();
  }

  async run(image: string, name: string, script: string, options: RunContainerOptions = {}): Promise<ContainerStop> {
    this.called("run", image, name);
    const scripted = this.scripts.find(([suffix]) => name.endsWith(suffix))?.[1];
    const startedAt = this.clock.now();
    // Removed while it runs, it stops at once, leaving nothing, as `docker rm --force` does.
    const removed = Promise.withResolvers<"removed">();
    this.running.set(name, () => removed.resolve("removed"));
    try {
      const ran = await Promise.race([scripted ? scripted({ image, name, script, options, clock: this.clock }) : {}, removed.promise]);
      if (ran === "removed") return { outcome: "exited" };
      const { stop = { outcome: "exited" }, files } = ran;
      this.files.set(name, files ?? { [RUN_PATH]: JSON.stringify({ startedAt: startedAt + 1e12, finishedAt: this.clock.now() + 1e12, exitCode: 0 }) });
      return stop;
    } finally {
      this.running.delete(name);
    }
  }

  async commit(name: string, image: string): Promise<void> {
    this.called("commit", name, image);
    this.images.add(image);
  }

  async removeContainer(name: string): Promise<void> {
    this.called("removeContainer", name);
    this.files.delete(name);
    this.running.get(name)?.();
  }

  async removeContainersNamed(prefix: string): Promise<string[]> {
    this.called("removeContainersNamed", prefix);
    const names = [...new Set([...this.files.keys(), ...this.running.keys()])].filter((name) => name.startsWith(prefix));
    for (const name of names) {
      this.files.delete(name);
      this.running.get(name)?.();
    }
    return names;
  }

  async readFile(name: string, path: string): Promise<string | undefined> {
    this.called("readFile", name, path);
    return this.files.get(name)?.[path];
  }

  async outputOf(image: string, script: string, setEnv: Record<string, string> = {}): Promise<Uint8Array> {
    this.scriptsRun.push({ method: "outputOf", image, script, setEnv });
    this.called("outputOf", image);
    return this.answer("outputOf") ?? new Uint8Array();
  }

  async openShellSession(image: string, name: string, env: string[] = []): Promise<ShellSession> {
    this.called("openShellSession", image, name);
    this.shellEnv.set(name, env);
    let closed = false;
    return {
      workdir: this.shellWorkdir,
      run: async (command, stdin = "") => {
        if (closed) throw new Error(`the shell session in ${name} has ended`);
        for (const script of this.shellScripts) {
          const result = await script({ image, name, command, stdin });
          if (result !== undefined) return { stdout: "", stderr: "", exitCode: 0, ...result };
        }
        return { stdout: "", stderr: "", exitCode: 0 };
      },
      close: async () => {
        closed = true;
        this.closedSessions.push(name);
      },
    };
  }

  async attach(image: string, script: string): Promise<number> {
    this.scriptsRun.push({ method: "attach", image, script });
    this.called("attach", image);
    return this.answer("attach") ?? 0;
  }

  async diskUsage(): Promise<string[]> {
    this.called("diskUsage");
    return this.answer("diskUsage") ?? [];
  }

  /** Itself: it has every image it's asked to run, so there's nothing to pull. */
  pullingMissing(): this {
    this.called("pullingMissing");
    return this;
  }
}
