/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Session Id: 8019cc0b-f637-43cc-b9b6-f72966f326ff
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

import { declarePromptSet, promptSetGitCheckout } from "thunderjar";

// This repository's prompt files at acdadb09 (2026-11-26), the commit before "Test tidy up" (#306):
// before the per-folder AGENTS.md and HUMANS.md files, the core-philosophy and github-general skills,
// and with red-green-tdd still there.
//
// promptSetGitCheckout swaps AGENTS.md, CLAUDE.md and the skill folders, not HUMANS.md, so the code
// state's HUMANS.md files stay as they are.
export default declarePromptSet(
  promptSetGitCheckout({
    repo: "https://github.com/dwjohnston/thunderjar.git",
    tag: "thunderjar/promptset/before-humans-md-2026-11-26",
  }),
);
