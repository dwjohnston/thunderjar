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

import { describe, expect, test } from "bun:test";
import { padEnd, padStart, plain, styles, unstyled, visibleLength } from "./colour.ts";

describe(styles, () => {
  test("wraps text in a style's codes, each turned off after it", () => {
    const paint = styles(true);

    expect(paint.green("done")).toBe("\x1b[32mdone\x1b[39m");
    expect(paint.error("Error:")).toBe("\x1b[31m\x1b[1mError:\x1b[22m\x1b[39m");
  });

  test("leaves text as it is when colour is off", () => {
    const paint = styles(false);

    expect(paint.green("done")).toBe("done");
    expect(paint.error("Error:")).toBe("Error:");
  });
});

describe("padding coloured text", () => {
  const paint = styles(true);

  test("counts only what's shown, not the colour codes", () => {
    const done = paint.green("done");

    expect(visibleLength(done)).toBe(4);
    expect(unstyled(done)).toBe("done");
    expect(unstyled(padEnd(done, 6))).toBe("done  ");
    expect(unstyled(padStart(done, 6))).toBe("  done");
  });

  test("leaves text that's already as wide as it is", () => {
    expect(padEnd(paint.red("failed"), 3)).toBe(paint.red("failed"));
  });

  test("the plain styles leave text as it is", () => {
    expect(plain.bold("x")).toBe("x");
  });
});
