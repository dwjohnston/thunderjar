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

// This repository's prompt files as they were on 2026-12-03, at commit 3d3034f8, in place of the
// code state's own.
export default declarePromptSet(
  promptSetGitCheckout({
    repo: "https://github.com/dwjohnston/thunderjar.git",
    tag: "thunderjar/promptset/current-2026-12-03",
  }),
);
