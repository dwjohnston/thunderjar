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

// This repository at the commit that made src/gauntlet/bank-transfer TypeScript, with its dependencies
// installed, so the container run works on it with the repo's everyday AGENTS.md and skills.
//
// The commit is on a line of history from before the gauntlet-bank-transfer task was added to
// .thunderjar/, so the container run can't read the hidden checks. Keep it that way if you move
// it: commit the challenge's change on top of this commit, then merge that into your branch.
//
// It names the commit, not a tag: the session that wrote it couldn't push tags. To move it to the
// convention, push `thunderjar/codestate/thunderjar-gauntlet-bank-transfer` at this commit and
// resolve it, as thunderjar-gauntlet does. Sealed: origin is removed.
export default declareCodeState({
  config: {
    repo: "https://github.com/dwjohnston/thunderjar.git",
    commit: "351d18ce569f2bc3478bf972d17449a315f04bf7",
  },
  applyParameter: (config) => `RUN git clone --quiet ${config.repo} /workspace \\
  && git -C /workspace fetch --quiet origin ${config.commit} \\
  && git -C /workspace checkout --quiet --detach ${config.commit} \\
  && git -C /workspace remote remove origin \\
  && cd /workspace && bun install --frozen-lockfile`,
});
