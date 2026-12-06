/*
 * 🤖 This file was created with AI
 *
 * Harness: Claude Code
 * Model: claude-opus-5-5
 * Session Id: session_01LCLeLiw2YB851n82Y1sd8t
 *
 * Humans: add your notes here
 */

// Asking the user before doing something that can't be undone, e.g. `purge`.
import type { Services } from "./services.ts";

/** Asks `question` where the command's text goes, and whether the answer typed was yes. */
export async function confirm(services: Pick<Services, "displayer" | "io">, question: string): Promise<boolean> {
  services.displayer.write(`${question} [y/N] `);
  const answer = await services.io.stdin.readLine();
  return /^y(es)?$/i.test((answer ?? "").trim());
}
