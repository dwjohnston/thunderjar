/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Model: claude-opus-5-5
 * Session Id: session_01LCLeLiDEM5mQ2hbv6fEsGg
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

// Commands run on this machine that aren't Docker: git, shell hooks, install commands.
//
// A command is an argv array, never a shell string. To run a string a user wrote, e.g. a hook, run
// it through a shell yourself: `["sh", "-c", command]`.

export type RunOptions = {
  /** The folder the command runs in. This process's by default. */
  cwd?: string;
  /** Variables added to this process's environment, replacing any of the same name. */
  env?: Record<string, string>;
  /** Written to the command's stdin, which is then closed. No stdin by default. */
  stdin?: string;
};

/** How a command ended. */
export type ProcessResult = {
  exitCode: number;
  /** stdout as text, untrimmed. */
  stdout: string;
  /** stdout as written, for output that isn't text, e.g. a git bundle. */
  stdoutBytes: Uint8Array;
  /** stderr as text, untrimmed. */
  stderr: string;
};

/** Running commands, so a test can pass a FakeProcess in its place. */
export interface Process {
  /** Runs `argv` and waits for it. Resolves whatever it exits with; rejects only if it can't be started. */
  run(argv: string[], options?: RunOptions): Promise<ProcessResult>;
  /** `run`, but rejects with a ProcessError, naming the command and its stderr, if it exits non-zero. */
  runOrThrow(argv: string[], options?: RunOptions): Promise<ProcessResult>;
}

/** A command that exited non-zero, from `runOrThrow`. */
export class ProcessError extends Error {
  constructor(
    readonly argv: string[],
    readonly exitCode: number,
    readonly stderr: string,
  ) {
    const reason = stderr.trim();
    super(`\`${argv.join(" ")}\` exited ${exitCode}${reason ? `: ${reason}` : ""}`);
    this.name = "ProcessError";
  }
}

/** `result`, or a ProcessError if it exited non-zero. For a Process's `runOrThrow`. */
export function throwIfFailed(argv: string[], result: ProcessResult): ProcessResult {
  if (result.exitCode !== 0) throw new ProcessError(argv, result.exitCode, result.stderr);
  return result;
}

/** Real commands. Built only at an entry point. */
export function createProcessService(): Process {
  const run = async (argv: string[], { cwd, env, stdin }: RunOptions = {}): Promise<ProcessResult> => {
    const child = Bun.spawn(argv, {
      cwd,
      env: env && { ...Bun.env, ...env },
      stdin: stdin === undefined ? "ignore" : new TextEncoder().encode(stdin),
      stdout: "pipe",
      stderr: "pipe",
    });
    const [stdoutBytes, stderr, exitCode] = await Promise.all([
      new Response(child.stdout).bytes(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    return { exitCode, stdout: new TextDecoder().decode(stdoutBytes), stdoutBytes, stderr };
  };
  return {
    run,
    runOrThrow: async (argv, options) => throwIfFailed(argv, await run(argv, options)),
  };
}
