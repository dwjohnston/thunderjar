/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Model: claude-opus-5-5
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */
import { describe, expect, test } from "bun:test";
import { projectHref } from "./ProjectSelector.tsx";

describe(projectHref, () => {
  test("names the project in the query, and starts on the first page", () => {
    expect(projectHref("garden shed", "/")).toBe("/?project=garden+shed#/");
  });
});
