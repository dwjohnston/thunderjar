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
import { styles } from "./colour.ts";
import { decimal, dollars, duration, envEntry, minute, plural, showValue, thousands } from "./format.ts";

describe("format", () => {
  test("thousands separates a rounded count", () => {
    expect(thousands(12480.4)).toBe("12,480");
    expect(thousands(7)).toBe("7");
  });

  test("duration is minutes and seconds, with hours once it's that long", () => {
    expect(duration(31_000)).toBe("0:31");
    expect(duration(125_400)).toBe("2:05");
    expect(duration(3_725_000)).toBe("1:02:05");
  });

  test("dollars is to three places, and says when it's less than a tenth of a cent", () => {
    expect(dollars(0.0614)).toBe("$0.061");
    expect(dollars(0)).toBe("$0.000");
    expect(dollars(0.0002)).toBe("<$0.001");
  });

  test("plural adds an s unless there's one", () => {
    expect(plural(1, "apple")).toBe("1 apple");
    expect(plural(0, "apple")).toBe("0 apples");
    expect(plural(2, "apple")).toBe("2 apples");
  });

  test("minute is a time in UTC, to the minute", () => {
    expect(minute("2026-10-01T12:12:59+02:00")).toBe("2026-10-01 10:12");
  });

  test("envEntry quotes a value a comma-separated list could misread", () => {
    expect(envEntry("COLOUR", "blue")).toBe("COLOUR=blue");
    expect(envEntry("GREETING", "hello, world")).toBe('GREETING="hello, world"');
    expect(envEntry("EMPTY", "")).toBe("EMPTY=");
  });

  test("decimal is the number as it is, or to the places asked for", () => {
    expect(decimal(1.25)).toBe("1.25");
    expect(decimal(1.25, 1)).toBe("1.3");
  });

  test("showValue shows a boolean, a number, a record of numbers, and anything else as JSON", () => {
    expect(showValue(true)).toBe("true");
    expect(showValue(2.5, 0)).toBe("3");
    expect(showValue({ apples: 3, pears: 2 })).toBe("{apples: 3, pears: 2}");
    expect(showValue(["a", 1])).toBe('["a",1]');
    expect(showValue(undefined)).toBe("undefined");
  });

  test("showValue colours a boolean when given styles that are on", () => {
    const paint = styles(true);
    expect(showValue(true, undefined, paint)).toBe(paint.green("true"));
    expect(showValue(false, undefined, paint)).toBe(paint.red("false"));
  });
});
