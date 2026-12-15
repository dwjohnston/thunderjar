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
import { ranAtLabel, runName } from "./TaskPage.tsx";
import type { TaskRun } from "./taskRuns.ts";

describe(runName, () => {
  test("shows the whole execution ID, not its last characters", () => {
    expect(runName({ executionId: "01JF0000000000000000EXEC40", name: "5-1" } as TaskRun)).toBe("01JF0000000000000000EXEC40 5-1");
  });
});

describe(ranAtLabel, () => {
  test("shows the date and time to the minute, in UTC", () => {
    expect(ranAtLabel("2026-12-01T09:15:42.123Z")).toBe("2026-12-01 09:15 UTC");
  });
});
