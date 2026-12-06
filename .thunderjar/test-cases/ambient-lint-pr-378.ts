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

import { declareTestCase } from "thunderjar";

// PR #378, from where it started: does the agent roll its own lint script, rather than extend the
// oxlint already set up? Three iterations each, since it only does so sometimes.
export default declareTestCase({
  baseImage: ["node20"],
  codeState: ["thunderjar-pr-378-start"],
  promptSet: ["none"],
  harnessModel: [
    "claude-code-2.1.326/claude-haiku-5-5",
    "claude-code-2.1.326/claude-sonnet-5-5",
    "claude-code-2.1.326/claude-opus-5-5",
  ],
  task: "ambient-lint-pr-378",
  initialPrompt: ["plain", "subagent-original"],
  iterations: 3,
});
