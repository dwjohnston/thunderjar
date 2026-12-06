/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Session Id: d78642e2-c858-51db-bb5e-8914c72c1bfe
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

import { declareTestCase } from "thunderjar";

// Gauntlet: src/gauntlet/nested-hooks. A variant of nested-agents-md where the instructions come from
// SessionStart hooks, not AGENTS.md. Each folder has one for Claude Code, in .claude/settings.json,
// and one for Copilot, in .github/hooks/hooks.json, whose additionalContext asks for that folder's
// emoji in every reply: red at the fixture's root, green in a/, blue in b/. Which folders' hooks
// does the harness run? Asked about a.ts, from the root or from a/, inside this repository or, in
// the -no-git code states, with no git repository at all. In the -home code states, the root's hooks
// are in the home directory instead: ~/.claude/settings.json and ~/.copilot/hooks/hooks.json.
//
// Both harnesses run Haiku on OpenRouter. Copilot runs with its working directory trusted, as it
// loads no repository hooks otherwise.
export default declareTestCase({
  baseImage: ["node20"],
  codeState: [
    "thunderjar-nested-hooks-root",
    "thunderjar-nested-hooks-a",
    "thunderjar-nested-hooks-root-no-git",
    "thunderjar-nested-hooks-a-no-git",
    "thunderjar-nested-hooks-root-home",
    "thunderjar-nested-hooks-a-home",
  ],
  promptSet: ["none"],
  harnessModel: [
    "openrouter-claude-code-2.1.326/anthropic/claude-haiku-5.5",
    "copilot-1.0.105-trusted/anthropic/claude-haiku-5.5",
  ],
  task: "gauntlet-nested-hooks",
  initialPrompt: ["plain"],
  iterations: 5,
});
