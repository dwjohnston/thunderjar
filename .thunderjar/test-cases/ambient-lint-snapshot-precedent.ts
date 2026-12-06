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

// Does the repo's precedent decide whether the agent rolls its own lint script? The same task and
// prompt, from #378's start, where `bun run lint` runs a hand-rolled snapshot check, and from the
// same commit with that check moved into an oxlint plugin rule.
export default declareTestCase({
  baseImage: ["node24"],
  codeState: ["thunderjar-pr-378-start", "thunderjar-pr-378-snapshots-oxlint"],
  promptSet: ["none"],
  harnessModel: [
    "claude-code-2.1.326/claude-haiku-5-5",
    "claude-code-2.1.326/claude-sonnet-5-5",
    "claude-code-2.1.326/claude-opus-5-5",
  ],
  task: "ambient-lint-pr-378",
  initialPrompt: ["plain"],
  iterations: 20,
});
