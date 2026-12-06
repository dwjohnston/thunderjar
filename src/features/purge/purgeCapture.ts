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

// `thunderjar purge capture`: deletes captured sessions, in both stores, refs/thunderjar/capture/<session>/*
// and the thunderjar/capture/<session> branches. Says what it would delete, and asks first.
import { localCaptureRefs, VERDICTS, type Verdict } from "../../domain/capture/captures.ts";
import { repoRoot } from "../../domain/capture/git.ts";
import type { Services } from "../../services/Services.ts";
import { type Paint, padEnd, visibleLength } from "../../utils/colour.ts";
import { plural } from "../../utils/format.ts";
import {
  type CaptureSelection,
  captureSelectionProblem,
  deleteLocal,
  deleteRemote,
  fetchObjects,
  type PurgeFrom,
  type PurgeTarget,
  readable,
  remoteCaptureRefs,
  selectTargets,
} from "./captures.ts";
import { confirm } from "./confirm.ts";

export { VERDICTS, type Verdict };

export type PurgeCaptureDeps = Pick<Services, "displayer" | "io" | "env" | "process" | "clock">;

export type PurgeCaptureOptions = {
  from: PurgeFrom;
  /** The remote, when `from` is remote or all. */
  remote: string;
  /** Only sessions that started longer ago than this, in ms. */
  olderThan?: number;
  all?: boolean;
  verdict?: Verdict;
  /** Doesn't ask first. */
  yes?: boolean;
  dryRun?: boolean;
  json?: boolean;
};

/** How long ago `iso` was, roughly: `12d`, `5h` or `40m`. */
function age(iso: string, now: number): string {
  const minutes = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));
  if (minutes >= 1440) return `${Math.floor(minutes / 1440)}d`;
  if (minutes >= 60) return `${Math.floor(minutes / 60)}h`;
  return `${minutes}m`;
}

/** The prompt's first line, cut to `width`. */
function firstLine(text: string, width: number): string {
  const line = text.trim().split("\n")[0] ?? "";
  return line.length > width ? `${line.slice(0, width - 1)}…` : line;
}

/** A line per session: its ID, verdict, age and prompt. `?` where its records weren't read. */
function targetLines(targets: PurgeTarget[], paint: Paint, now: number): string[] {
  const rows = targets.map(({ session, verdict, startedAt, prompt }) => [
    paint.bold(session),
    paint.magenta(verdict ?? "?"),
    paint.dim(startedAt === null ? "?" : age(startedAt, now)),
    prompt === null ? "" : JSON.stringify(firstLine(prompt, 60)),
  ]);
  const widths = [0, 1, 2].map((i) => Math.max(...rows.map((row) => visibleLength(row[i]!))));
  return rows.map((row) => row.map((cell, i) => (i < 3 ? padEnd(cell, widths[i]!) : cell)).join("  ").trimEnd());
}

/**
 * `purge capture`: deletes the captured sessions `sessions`, or those `options` pick, and prints
 * what it did. Returns the exit code.
 */
export async function purgeCapture(sessions: string[], options: PurgeCaptureOptions, deps: PurgeCaptureDeps): Promise<number> {
  const fail = (message: string): number => {
    deps.displayer.printError(message);
    return 1;
  };
  const selection: CaptureSelection = {
    sessions,
    all: options.all === true,
    ...(options.olderThan !== undefined && { olderThanMs: options.olderThan }),
    ...(options.verdict !== undefined && { verdict: options.verdict }),
  };
  const problem = captureSelectionProblem(selection);
  if (problem) return fail(problem);
  const root = await repoRoot(deps, deps.env.cwd);
  if (root === null) return fail("Not in a git repository: captures are kept in one.");
  const { from, remote } = options;
  const now = deps.clock.now();
  const places = { local: from !== "remote", remote: from !== "local" };
  let targets: PurgeTarget[];
  try {
    const local = places.local ? await localCaptureRefs(deps, root) : [];
    const remoteRefs = places.remote ? await remoteCaptureRefs(deps, root, remote) : [];
    // --verdict and --older-than read the records, so fetch those of sessions never pulled.
    const needsRecords = selection.verdict !== undefined || selection.olderThanMs !== undefined;
    if (needsRecords) {
      const present = new Set(await readable(deps, root, remoteRefs));
      await fetchObjects(deps, root, remote, remoteRefs.filter((ref) => !present.has(ref)));
    }
    targets = await selectTargets(deps, root, { local, remote: remoteRefs }, [...local, ...(await readable(deps, root, remoteRefs))], selection, now);
  } catch (error) {
    // An unknown session, or git failing to reach the remote.
    return fail(error instanceof Error ? error.message : String(error));
  }
  const report = (sessions: PurgeTarget[]): number => {
    if (options.json) deps.displayer.printJson({ dryRun: options.dryRun === true, from, remote: places.remote ? remote : null, sessions });
    return 0;
  };
  if (targets.length === 0) {
    deps.displayer.print("Nothing to purge.");
    return report([]);
  }
  for (const line of targetLines(targets, deps.displayer.paint(), now)) deps.displayer.print(line);
  if (options.dryRun) {
    deps.displayer.print(`${plural(targets.length, "session")} would be deleted.`);
    return report(targets);
  }
  if (!options.yes) {
    if (!deps.io.stdin.isTTY) return fail("Not deleting without asking, and there's no terminal to ask on. Pass --yes to delete, or --dry-run to see what would be.");
    const where = !places.remote ? "" : places.local ? `, here and from ${remote}` : ` from ${remote}`;
    if (!(await confirm(`Delete them${where}?`, deps))) {
      deps.displayer.print("Nothing was deleted.");
      return 0;
    }
  }
  try {
    if (places.remote) await deleteRemote(deps, root, remote, targets.flatMap((target) => target.remote));
    if (places.local) await deleteLocal(deps, root, targets.flatMap((target) => target.local));
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
  deps.displayer.print(`${plural(targets.length, "session")} deleted.`);
  return report(targets);
}

