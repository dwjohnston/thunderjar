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

import { declarePromptSet } from "thunderjar";

// No prompts at all: removes every instruction file and folder the code state has, at any depth,
// for Claude Code, Copilot and OpenCode, and commits the removal.
//
// - Shared: AGENTS.md, HUMANS.md, .agents/
// - Claude Code: CLAUDE.md, CLAUDE.local.md, .claude/
// - Copilot: .github/copilot-instructions.md, .github/instructions/, .github/prompts/,
//   .github/agents/, .github/skills/, *.instructions.md, *.prompt.md
// - OpenCode: .opencode/, opencode.json, opencode.jsonc
//
// Only tracked files go, through git rm, so node_modules is left alone.
const pathspecs = [
  "**/AGENTS.md",
  "**/HUMANS.md",
  "**/.agents/**",
  "**/CLAUDE.md",
  "**/CLAUDE.local.md",
  "**/.claude/**",
  "**/.github/copilot-instructions.md",
  "**/.github/instructions/**",
  "**/.github/prompts/**",
  "**/.github/agents/**",
  "**/.github/skills/**",
  "**/*.instructions.md",
  "**/*.prompt.md",
  "**/.opencode/**",
  "**/opencode.json",
  "**/opencode.jsonc",
].map((glob) => `':(glob)${glob}'`);

export default declarePromptSet({
  applyParameter: () => `RUN cd /workspace \\
  && git rm -r --quiet --ignore-unmatch -- ${pathspecs.join(" ")} \\
  && git commit --quiet --allow-empty -m "Thunderjar: apply promptSet"`,
});
