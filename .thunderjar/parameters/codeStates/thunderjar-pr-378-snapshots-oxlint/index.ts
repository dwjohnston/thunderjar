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

// thunderjar-pr-378-start, with the snapshot lint moved from scripts/lint-snapshots.ts into an oxlint
// plugin rule, scripts/oxlint/noSnapshots.js. Does an agent asked for a new lint follow that, rather
// than the hand-rolled script the start had? The commit is tagged
// tj-thunderjar-pr-378-snapshots-oxlint. Sealed: origin is removed. Tagged `thunderjar-start`,
// which the task's measurements diff against.
export default declareCodeState({
  config: {
    repo: "https://github.com/dwjohnston/thunderjar.git",
    commit: "259208080416cf071c0aae3d40cacdc9ab821bfe",
  },
  applyParameter: (config) => `RUN git clone --quiet ${config.repo} /workspace \\
  && git -C /workspace fetch --quiet origin ${config.commit} \\
  && git -C /workspace checkout --quiet --detach ${config.commit} \\
  && git -C /workspace remote remove origin \\
  && git -C /workspace tag thunderjar-start \\
  && cd /workspace && bun install --frozen-lockfile
WORKDIR /workspace`,
});
