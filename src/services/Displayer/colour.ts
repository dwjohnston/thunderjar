/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Model: claude-opus-5-5
 * Session Id: 59b8836a-3b3e-41c0-9575-a82add14e327
 * Supervising engineer: blacksheep-bot
 *
 *
 * Humans: add your notes here
 *
 *
 */

// Whether what the CLI writes is coloured. A terminal is; anything else, e.g. a pipe or a file, is
// left plain, so output that's read by scripts and tests stays the same. `NO_COLOR` turns colour
// off, and `FORCE_COLOR` turns it on, as most CLIs do. The styles themselves are src/utils/colour.ts.
import type { Env } from "../Env/Env.ts";
import { type Paint, styles } from "../../utils/colour.ts";

/** Whether text written to `out` should be coloured, given the environment's `variables`. */
export function colourFor(out: { isTTY?: boolean }, variables: Env["variables"]): boolean {
  const { NO_COLOR, FORCE_COLOR, TERM } = variables;
  if (NO_COLOR !== undefined && NO_COLOR !== "") return false;
  if (FORCE_COLOR !== undefined && FORCE_COLOR !== "" && FORCE_COLOR !== "0") return true;
  return out.isTTY === true && TERM !== "dumb";
}

/** A set of styles for `out`, which colour text only if `out` should be coloured. */
export const painter = (out: { isTTY?: boolean }, variables: Env["variables"]): Paint => styles(colourFor(out, variables));
