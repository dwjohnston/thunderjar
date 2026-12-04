/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Session Id: session_01LCLeLkDRJxkmE3KTtKDeyE
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

import { codeStateGitCheckout, declareCodeState } from "thunderjar";

// This repository at the commit that made src/gauntlet/bank-transfer TypeScript, with its dependencies
// installed, so the container run works on it with the repo's everyday AGENTS.md and skills.
//
// The tag's commit is on a line of history from before the gauntlet-bank-transfer task was added to
// .thunderjar/, so the container run can't read the hidden checks. Keep it that way if you move
// it: commit the challenge's change on top of this commit, then move the tag to it.
export default declareCodeState(
  codeStateGitCheckout({
    repo: "https://github.com/dwjohnston/thunderjar.git",
    tag: "thunderjar/codestate/thunderjar-gauntlet-bank-transfer",
    install: "bun install --frozen-lockfile",
  }),
);
