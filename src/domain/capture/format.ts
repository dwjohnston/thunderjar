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

// How captures are printed: `capture list`'s table, and one session's records for `capture show`.
import type { Capture } from "./captures.ts";
import type { StoreKind } from "./git.ts";
import { branchName, refName } from "./names.ts";
import type { StartRecord, TurnRecord } from "./records.ts";

function firstLine(text: string, width: number): string {
  const line = text.trim().split("\n")[0] ?? "";
  return line.length > width ? `${line.slice(0, width - 1)}…` : line;
}

/** A row per capture: when it started, its harness, verdict, turns, session and prompt. */
export function formatTable(captures: Capture[]): string {
  if (captures.length === 0) return "No captures. Turn capture on with `thunderjar capture install --harness <harness>`.";
  const rows = captures.map((capture) => [
    capture.startedAt.slice(0, 16).replace("T", " "),
    capture.start.agent.harness,
    capture.verdict,
    String(capture.turns),
    capture.session,
    firstLine(capture.prompt, 60),
  ]);
  const header = ["Started", "Harness", "Verdict", "Turns", "Session", "Prompt"];
  const widths = header.map((title, column) => Math.max(title.length, ...rows.map((row) => row[column]!.length)));
  return [header, ...rows].map((row) => row.map((cell, column) => cell.padEnd(widths[column]!)).join("  ").trimEnd()).join("\n");
}

export type ShownRecord = { subject: string; record: StartRecord | TurnRecord };
/** One session's records, start first, then its turns in order, and the store they were read from. */
export type ShownCapture = { session: string; store: StoreKind; records: ShownRecord[] };

/** How someone else fetches the session from `origin`, once it's pushed. */
export function fetchHint({ session, store }: Pick<ShownCapture, "session" | "store">): string {
  if (store === "branch") return `git fetch origin ${branchName(session)}:${branchName(session)}`;
  const prefix = refName(session, "start").slice(0, -"start".length);
  return `git fetch origin '${prefix}*:${prefix}*'`;
}

/** Plain text: a header, then each record as its subject and JSON. */
export function formatCapture(capture: ShownCapture): string {
  const header = [`Session: ${capture.session}`, `Store: ${capture.store}`, `Fetch: ${fetchHint(capture)}`];
  const records = capture.records.map(({ subject, record }) => `${subject}\n${JSON.stringify(record, null, 2)}`);
  return [header.join("\n"), ...records].join("\n\n");
}
