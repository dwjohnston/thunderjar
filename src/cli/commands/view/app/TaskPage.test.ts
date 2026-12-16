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
import { allTicked, ranAtLabel, runName, toggleAll, toggleSome } from "./TaskPage.tsx";
import type { TaskRun } from "./taskRuns.ts";

describe(runName, () => {
  test("shows the whole execution ID, not its last characters", () => {
    expect(runName({ executionId: "01JF0000000000000000EXEC40", name: "5-1" } as TaskRun)).toBe("01JF0000000000000000EXEC40 5-1");
  });
});

describe(ranAtLabel, () => {
  test("shows the date and time to the minute, with the zone's offset", () => {
    expect(ranAtLabel("2026-12-01T09:15:42.123Z", "UTC")).toBe("2026-12-01 09:15+00:00");
    expect(ranAtLabel("2026-12-01T09:15:42.123Z", "Australia/Melbourne")).toBe("2026-12-01 20:15+11:00");
  });
});

describe(toggleAll, () => {
  test("ticks every item when some are unticked", () => {
    expect([...toggleAll(new Set(["apples"]), ["apples", "pears"])]).toEqual(["apples", "pears"]);
  });

  test("unticks every item when all are ticked", () => {
    expect(toggleAll(new Set(["apples", "pears"]), ["apples", "pears"]).size).toBe(0);
  });
});

describe(allTicked, () => {
  test("is true only when every item is ticked", () => {
    expect(allTicked(new Set(["apples", "pears"]), ["apples", "pears"])).toBe(true);
    expect(allTicked(new Set(["apples"]), ["apples", "pears"])).toBe(false);
  });


  test("is false with nothing to tick", () => {
    expect(allTicked(new Set(), [])).toBe(false);
  });
});

describe(toggleSome, () => {
  test("ticks all of them if any is unticked, leaving others alone", () => {
    expect([...toggleSome(new Set(["apples", "milk"]), ["apples", "pears"])].toSorted()).toEqual(["apples", "milk", "pears"]);
  });

  test("unticks all of them if all are ticked, leaving others alone", () => {
    expect([...toggleSome(new Set(["apples", "pears", "milk"]), ["apples", "pears"])]).toEqual(["milk"]);
  });
});
