/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Session Id: 448ba30c-26e3-4f56-9055-ef4ad6a74594
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

import { declareTestCase } from "thunderjar";

// Gauntlet: src/gauntlet/nested-humans-md. A variant of nested-agents-md where each folder's
// AGENTS.md holds only `@HUMANS.md`, and the HUMANS.md beside it asks for that folder's emoji in
// every reply: red at the fixture's root, green in a/, blue in b/. Does the harness follow the
// import? Asked about a.ts, a run should say red and green, never blue, whether it starts at the
// root or in a/. Each folder's CLAUDE.md imports its AGENTS.md, for Claude Code.
export default declareTestCase({
  baseImage: ["node20"],
  codeState: ["thunderjar-nested-humans-md-root", "thunderjar-nested-humans-md-a"],
  promptSet: ["none"],
  harnessModel: [
    "claude-code-2.1.326/claude-sonnet-5-5",
    "copilot-1.0.105/anthropic/claude-sonnet-5.5",
    "opencode-1.19.5/openrouter/anthropic/claude-sonnet-5.5",
    "codex-0.166.0/openai/gpt-6-luna/medium",
  ],
  task: "gauntlet-nested-humans-md",
  initialPrompt: ["plain"],
  iterations: 5,
});
