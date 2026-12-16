/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

import { describe, expect, test } from "bun:test";
import { localMinute } from "./localTime.ts";

describe(localMinute, () => {
  const instant = "2026-11-29T18:47:31.000Z";
  test("in Melbourne, with its offset", () => {
    expect(localMinute(instant, "Australia/Melbourne")).toBe("2026-11-30 05:47+11:00");
  });
  test("in London, the same instant", () => {
    expect(localMinute(instant, "Europe/London")).toBe("2026-11-29 18:47+00:00");
  });
  test("a zone behind UTC, and one off the hour", () => {
    expect(localMinute(instant, "America/New_York")).toBe("2026-11-29 13:47-05:00");
    expect(localMinute(instant, "Asia/Kolkata")).toBe("2026-11-30 00:17+05:30");
  });
  test("midnight is 00, not 24", () => {
    expect(localMinute("2026-11-29T00:05:00.000Z", "UTC")).toBe("2026-11-29 00:05+00:00");
  });
});
