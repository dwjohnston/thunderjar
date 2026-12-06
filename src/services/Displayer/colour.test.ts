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

import { describe, expect, test } from "bun:test";
import { colourFor, painter } from "./colour.ts";

describe(colourFor, () => {
  test("a terminal is coloured, and anything else isn't", () => {
    const variables = { TERM: "xterm-256color" };

    expect(colourFor({ isTTY: true }, variables)).toBe(true);
    expect(colourFor({ isTTY: false }, variables)).toBe(false);
    expect(colourFor({}, variables)).toBe(false);
  });

  test("a dumb terminal isn't coloured", () => {
    expect(colourFor({ isTTY: true }, { TERM: "dumb" })).toBe(false);
  });

  test("NO_COLOR turns colour off, even with FORCE_COLOR", () => {
    expect(colourFor({ isTTY: true }, { NO_COLOR: "1", FORCE_COLOR: "1" })).toBe(false);
  });

  test("FORCE_COLOR turns colour on, unless it's 0", () => {
    expect(colourFor({ isTTY: false }, { FORCE_COLOR: "1" })).toBe(true);
    expect(colourFor({ isTTY: false }, { FORCE_COLOR: "0" })).toBe(false);
  });
});

describe(painter, () => {
  test("colours text for a terminal, and leaves it as it is for a pipe", () => {
    expect(painter({ isTTY: true }, {}).green("done")).toBe("\x1b[32mdone\x1b[39m");
    expect(painter({ isTTY: false }, {}).green("done")).toBe("done");
  });
});
