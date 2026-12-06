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

import { declareCodeState } from "thunderjar";

// This repository at f184056c, the commit PR #378 ("Lint check for ambient non-determinism")
// started from. oxlint is already set up, and `bun run lint` already runs two hand-rolled scripts
// beside it. Sealed: origin is removed, so the agent can't read #378's answer. Tagged
// `thunderjar-start`, which the task's measurements diff against.
export default declareCodeState({
  config: {
    repo: "https://github.com/dwjohnston/thunderjar.git",
    commit: "f184056c05ba4523cc6d6354e4ccb75632c21812",
  },
  applyParameter: (config) => `RUN git clone --quiet ${config.repo} /workspace \\
  && git -C /workspace fetch --quiet origin ${config.commit} \\
  && git -C /workspace checkout --quiet --detach ${config.commit} \\
  && git -C /workspace remote remove origin \\
  && git -C /workspace tag thunderjar-start \\
  && cd /workspace && bun install --frozen-lockfile
WORKDIR /workspace`,
});
