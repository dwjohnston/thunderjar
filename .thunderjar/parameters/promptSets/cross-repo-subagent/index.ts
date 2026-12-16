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

import { declarePromptSet } from "thunderjar";

// For the thunderjar-cross-repo-* code states: repo a gains an AGENTS.md telling the agent to
// explore other directories only through a subagent, and a CLAUDE.md that imports it. Committed in
// repo a, which is its own git repository. Compared with `none`, where repo a has no instructions.
export default declarePromptSet({
  applyParameter: (_config, ctx) => `COPY ${ctx.dir}/ /workspace/
RUN cd /workspace/a && git add -A && git commit --quiet -m "Thunderjar: apply promptSet"`,
});
