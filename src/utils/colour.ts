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

// Colour for text shown on a terminal, as ANSI codes. Pure: whether to colour is the caller's to
// say. The services decide it from the terminal and the environment.

/** Each style's ANSI codes: the one that turns it on, and the one that turns it off. */
const STYLES = {
  bold: [1, 22],
  dim: [2, 22],
  red: [31, 39],
  green: [32, 39],
  yellow: [33, 39],
  blue: [34, 39],
  magenta: [35, 39],
  cyan: [36, 39],
} as const;

type Style = keyof typeof STYLES;

/** A set of styles: `paint.green("done")` is coloured if `enabled`, or else the text as it is. */
export function styles(enabled: boolean) {
  const style =
    (...names: Style[]) =>
    (text: string): string =>
      enabled ? names.reduce((styled, name) => `\x1b[${STYLES[name][0]}m${styled}\x1b[${STYLES[name][1]}m`, text) : text;
  return {
    enabled,
    bold: style("bold"),
    dim: style("dim"),
    red: style("red"),
    green: style("green"),
    yellow: style("yellow"),
    blue: style("blue"),
    magenta: style("magenta"),
    cyan: style("cyan"),
    error: style("bold", "red"),
  };
}

/** Styles text for one output: `paint.green("done")`, or the text as it is if colour is off. */
export type Paint = ReturnType<typeof styles>;

/** Styles that leave text as it is: the default for anything that renders output, e.g. in tests. */
export const plain = styles(false);

/** `text` without its colour codes. */
// oxlint-disable-next-line no-control-regex -- matching the escape character is the point.
export const unstyled = (text: string) => text.replace(/\x1b\[\d+m/g, "");

/** How wide `text` is on a terminal: its length without colour codes. */
export const visibleLength = (text: string) => unstyled(text).length;

/** `text` padded with spaces on the right to `width`, not counting its colour codes. */
export const padEnd = (text: string, width: number) => text + " ".repeat(Math.max(0, width - visibleLength(text)));

/** `text` padded with spaces on the left to `width`, not counting its colour codes. */
export const padStart = (text: string, width: number) => " ".repeat(Math.max(0, width - visibleLength(text))) + text;
