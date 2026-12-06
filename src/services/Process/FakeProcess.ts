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

import { type Process, type ProcessResult, type RunOptions, throwIfFailed } from "./Process";

/** One command a FakeProcess was asked to run. */
export type ProcessCall = { argv: string[] } & RunOptions;

/** What a scripted command does. Exits 0 with no output unless it says otherwise. */
export type ScriptedOutput = { exitCode?: number; stdout?: string | Uint8Array; stderr?: string };

/** A scripted output, or a function of the call returning one. A function that throws is a command that can't be started. */
export type Script = ScriptedOutput | ((call: ProcessCall) => ScriptedOutput | Promise<ScriptedOutput>);

/** Which calls a script answers: exactly this argv, or any call the predicate accepts. */
export type CallMatcher = string[] | ((call: ProcessCall) => boolean);

const sameArgv = (a: string[], b: string[]) => a.length === b.length && a.every((arg, i) => arg === b[i]);

/**
 * A Process that runs nothing. Each call is answered by the first script whose matcher accepts it,
 * and recorded in `calls`. A call no script answers rejects, naming the command.
 */
export class FakeProcess implements Process {
  /** Every call, in order, whether a script answered it or not. */
  readonly calls: ProcessCall[] = [];
  private readonly scripts: { matches: (call: ProcessCall) => boolean; script: Script }[] = [];

  /** Answers the calls `matcher` accepts with `script`. Earlier scripts win. Returns this, to chain. */
  on(matcher: CallMatcher, script: Script): this {
    const matches = typeof matcher === "function" ? matcher : (call: ProcessCall) => sameArgv(call.argv, matcher);
    this.scripts.push({ matches, script });
    return this;
  }

  async run(argv: string[], options: RunOptions = {}): Promise<ProcessResult> {
    const call: ProcessCall = { argv: [...argv], ...options };
    this.calls.push(call);
    const found = this.scripts.find(({ matches }) => matches(call));
    if (found === undefined) throw new Error(`FakeProcess: no script for \`${argv.join(" ")}\``);
    const { exitCode = 0, stdout = "", stderr = "" } = typeof found.script === "function" ? await found.script(call) : found.script;
    const stdoutBytes = typeof stdout === "string" ? new TextEncoder().encode(stdout) : stdout.slice();
    return { exitCode, stdout: new TextDecoder().decode(stdoutBytes), stdoutBytes, stderr };
  }

  async runOrThrow(argv: string[], options?: RunOptions): Promise<ProcessResult> {
    return throwIfFailed(argv, await this.run(argv, options));
  }
}
