/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Session Id: session_01LCLeLihXvsaKQZdBjhN81n
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

import { codeStateGitCheckout, declareCodeState } from "thunderjar";

// This repository at the commit that added src/gauntlet, with its dependencies installed, so the
// agent works on a gauntlet challenge with the repo's everyday AGENTS.md, skills and tooling.
//
// The commit is the one before the gauntlet's task and test cases were added to .thunderjar/, so
// the agent can't read their measurements. Keep it that way if you move it: only the challenges in
// src/gauntlet need to be in it, not a newer Thunderjar.
export default declareCodeState(
  codeStateGitCheckout({
    repo: "https://github.com/dwjohnston/thunderjar.git",
    tag: "tj-thunderjar-gauntlet",
    install: "bun install --frozen-lockfile",
  }),
);
