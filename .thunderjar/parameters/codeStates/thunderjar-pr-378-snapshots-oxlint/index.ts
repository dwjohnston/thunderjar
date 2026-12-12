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
// plugin rule, scripts/oxlint/noSnapshots.ts. Does an agent asked for a new lint follow that, rather
// than the hand-rolled script the start had? The commit is tagged
// tj-thunderjar-pr-378-snapshots-oxlint. Sealed: origin is removed. Tagged `thunderjar-start`,
// which the task's measurements diff against.
//
// Needs Node 24, e.g. the node24 base image: oxlint loads the plugin with Node, and Node 20 can't
// load .ts.
export default declareCodeState({
  config: {
    repo: "https://github.com/dwjohnston/thunderjar.git",
    commit: "f7ddf7b40698a122f0c51a04be8fd43a2273533f",
  },
  applyParameter: (config) => `RUN git clone --quiet ${config.repo} /workspace \\
  && git -C /workspace fetch --quiet origin ${config.commit} \\
  && git -C /workspace checkout --quiet --detach ${config.commit} \\
  && git -C /workspace remote remove origin \\
  && git -C /workspace tag thunderjar-start \\
  && cd /workspace && bun install --frozen-lockfile
WORKDIR /workspace`,
});
