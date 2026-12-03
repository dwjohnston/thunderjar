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

import { declareCodeState } from "thunderjar";

// This repository at the commit that added src/gauntlet/bank-transfer, with its dependencies
// installed, so the container run works on it with the repo's everyday AGENTS.md and skills.
//
// The commit is the one before the gauntlet-bank-transfer task was added to .thunderjar/, so the
// container run can't read the hidden checks. Keep it that way if you move it.
//
// It names the commit, not a tag: the session that wrote it couldn't push tags. To move it to the
// convention, push `thunderjar/codestate/thunderjar-gauntlet-bank-transfer` at this commit and
// resolve it, as thunderjar-gauntlet does. Sealed: origin is removed.
export default declareCodeState({
  config: {
    repo: "https://github.com/dwjohnston/thunderjar.git",
    commit: "2ff10ed3921021bf2667a1075af58a1dab5f93e9",
  },
  applyParameter: (config) => `RUN git clone --quiet ${config.repo} /workspace \\
  && git -C /workspace fetch --quiet origin ${config.commit} \\
  && git -C /workspace checkout --quiet --detach ${config.commit} \\
  && git -C /workspace remote remove origin \\
  && cd /workspace && bun install --frozen-lockfile`,
});
