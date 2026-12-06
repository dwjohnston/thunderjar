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

import { declareBaseImage } from "thunderjar";

// node20, on Node 24, which loads .ts files: oxlint runs JS plugins with Node, so a plugin written
// in TypeScript needs it. With bun, which the bunTestFile measurement runs its tests with, and a
// git identity, so the agent and a prompt set can commit. `--system`, so a harness that runs as
// another user has it too.
export default declareBaseImage({
  applyParameter: () => `FROM node:24-bookworm
RUN npm install --global bun@1.3.14
RUN git config --system user.name "Thunderjar agent" \\
  && git config --system user.email agent@thunderjar.invalid`,
});
