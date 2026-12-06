/*
 * 🤖 This file was created with AI
 *
 * Harness: Claude Code
 * Model: claude-opus-5-5
 * Session Id: c5299d71-1f4b-4472-9950-df42605e10cc
 *
 * Humans: add your notes here
 */

// Pending prompts, the capture log, and Claude Code's transcript: the files a hook reads and writes
// besides the refs.
import { repoRoot } from "../../domain/capture/git.ts";
import { verboseLogging } from "../../domain/capture/settings.ts";
import { parseTranscript, type TranscriptEntry } from "../../domain/capture/transcript.ts";
import type { Services } from "../../services/Services.ts";
import { captureDir } from "./git.ts";

// --- pending prompts ---

type PendingDeps = Pick<Services, "process" | "fs">;

/** Where a prompt hook leaves the prompts of a later turn for the stop hook. */
export async function pendingPath(root: string, sessionId: string, deps: Pick<Services, "process">): Promise<string> {
  return `${await captureDir(root, deps)}/${sessionId}/pending.json`;
}

export type Pending = { prompts: { text: string; submittedAt: string }[] };

export async function readPending(root: string, sessionId: string, deps: PendingDeps): Promise<Pending> {
  const path = await pendingPath(root, sessionId, deps);
  return (await deps.fs.exists(path)) ? (JSON.parse(await deps.fs.readText(path)) as Pending) : { prompts: [] };
}

/**
 * Adds a prompt to the pending file. A turn can have more than one, e.g. when the user interrupts the agent:
 * Claude Code doesn't run the Stop hook then, so the next prompt joins the same turn.
 */
export async function addPending(root: string, sessionId: string, text: string, deps: PendingDeps & Pick<Services, "clock">): Promise<void> {
  const pending = await readPending(root, sessionId, deps);
  pending.prompts.push({ text, submittedAt: new Date(deps.clock.now()).toISOString() });
  await deps.fs.write(await pendingPath(root, sessionId, deps), `${JSON.stringify(pending, null, 2)}\n`);
}

/** Deletes the pending file, once the turn that holds its prompts is recorded. */
export async function clearPending(root: string, sessionId: string, deps: PendingDeps): Promise<void> {
  await deps.fs.remove(await pendingPath(root, sessionId, deps)).catch(() => {});
}

// --- logging ---

type LogDeps = Pick<Services, "process" | "fs" | "clock">;

/** Where the hooks log: `.thunderjar/logs/` in the repository, which thunderjar gitignores. */
export function logDir(root: string): string {
  return `${root}/.thunderjar/logs`;
}

/** Adds a line to the repository's `capture.log`, after what it holds already. */
async function appendLog(cwd: string, hook: string, message: string, deps: LogDeps) {
  try {
    const root = await repoRoot(deps, cwd);
    if (!root) return;
    const path = `${logDir(root)}/capture.log`;
    const before = (await deps.fs.exists(path)) ? await deps.fs.readText(path) : "";
    await deps.fs.write(path, `${before}${new Date(deps.clock.now()).toISOString()} ${hook}: ${message}\n`);
  } catch {
    // Nothing more to do: a hook must never fail the session.
  }
}

/**
 * Appends a failure to `.thunderjar/logs/capture.log`. The hooks never fail the session, so this is
 * where their errors go. Outside a git repository there's nowhere to write, and the error is dropped.
 */
export async function logError(cwd: string, hook: string, error: unknown, deps: LogDeps): Promise<void> {
  await appendLog(cwd, hook, error instanceof Error ? (error.stack ?? error.message) : String(error), deps);
}

export type Log = (message: string) => Promise<void>;

/**
 * A logger for one hook run. With `THUNDERJAR_CAPTURE_LOG_LEVEL=verbose` it appends each message to
 * `.thunderjar/logs/capture.log`; otherwise it does nothing. Never stdout: a harness may add that to
 * the agent's context.
 */
export function verboseLogger(cwd: string, hook: string, deps: LogDeps & Pick<Services, "env">): Log {
  if (!verboseLogging(deps.env.variables)) return async () => {};
  return (message) => appendLog(cwd, hook, message, deps);
}

// --- Claude Code's transcript ---

/** Reads a session transcript, one JSON object per line. Empty when there's no file yet. */
export async function readTranscript(path: string | undefined, deps: Pick<Services, "fs">): Promise<TranscriptEntry[]> {
  if (!path || !(await deps.fs.exists(path))) return [];
  return parseTranscript(await deps.fs.readText(path));
}
