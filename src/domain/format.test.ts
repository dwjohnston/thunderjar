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
import { styles } from "../utils/colour.ts";
import { paintStatus, pushFailure, secretFiles, showResolved, showStat } from "./format.ts";

describe("format", () => {
  test("paintStatus colours complete green, failed red, and anything else yellow", () => {
    const paint = styles(true);
    expect(paintStatus("complete", paint)).toBe(paint.green("complete"));
    expect(paintStatus("failed", paint)).toBe(paint.red("failed"));
    expect(paintStatus("running", paint)).toBe(paint.yellow("running"));
  });

  test("secretFiles names the first three files, and says there are more", () => {
    expect(secretFiles({ name: "API_KEY", files: 1, paths: ["/a"] })).toBe("1 file: /a");
    expect(secretFiles({ name: "API_KEY", files: 5, paths: ["/a", "/b", "/c", "/d"] })).toBe("5 files: /a, /b, /c, …");
  });

  test("pushFailure names the registry to log in to", () => {
    expect(pushFailure("ghcr.io/acme/app:prerun-1", new Error("denied"))).toBe(
      "Pushing ghcr.io/acme/app:prerun-1 failed: denied\nCheck that your Docker login for ghcr.io can push to ghcr.io/acme/app: on ghcr.io, a token needs the write:packages scope.",
    );
  });

  test("showResolved shows a string as it is, and anything else as JSON", () => {
    expect(showResolved("a1b2c3")).toBe("a1b2c3");
    expect(showResolved({ commit: "a1b2c3" })).toBe('{"commit":"a1b2c3"}');
  });

  test("showStat shows a rate as a fraction, a count as it is, and anything else to one place", () => {
    expect(showStat("rate", 0.5, 4)).toBe("2/4");
    expect(showStat("count", 3, 4)).toBe("3");
    expect(showStat("mean", 1.25, 4)).toBe("1.3");
    expect(showStat("mean", undefined, 0)).toBe("–");
  });
});
