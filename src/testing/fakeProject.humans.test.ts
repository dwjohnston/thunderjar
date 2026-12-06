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

import { describe, expect, it } from "bun:test";
import { loadTestCase } from "../domain/config/testCase.ts";
import { declareTestCase } from "../export/declarations.ts";
import { instruments } from "../instruments/instruments.ts";
import { fakeProject, smallProject } from "./fakeProject.ts";

describe(fakeProject, () => {
  it("holds a project in memory, for code that loads one", async () => {
    const project = fakeProject({
      ...smallProject(),
      testCases: {
        "three-times": declareTestCase({
          baseImage: ["node20"],
          codeState: ["baseline"],
          promptSet: ["tidy"],
          harnessModel: ["fake-harness/small"],
          task: "is-prime",
          initialPrompt: ["plain"],
          iterations: 3,
        }),
      },
    });

    const testCase = await loadTestCase(project, instruments, project.root, "three-times");

    expect(testCase.iterations).toBe(3);
    expect(project.root).toBe("/project/.thunderjar");
    expect(await project.fs.exists("/project/.thunderjar/test-cases/three-times.ts")).toBe(true);
  });
});
