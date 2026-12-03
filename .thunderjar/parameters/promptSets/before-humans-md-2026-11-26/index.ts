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

import { declarePromptSet, promptSetGitCheckout } from "thunderjar";

// This repository's prompt files at acdadb09 (2026-11-26), the commit before "Test tidy up" (#306):
// before the per-folder AGENTS.md and HUMANS.md files, the core-philosophy and github-general skills,
// and with red-green-tdd still there.
//
// promptSetGitCheckout swaps AGENTS.md, CLAUDE.md and the skill folders, not HUMANS.md. The old
// AGENTS.md starts with @HUMANS.md, so the HUMANS.md files are swapped too, outside src/gauntlet:
// the code state's go, and the commit's come in. The commit is already fetched by then.
const checkout = promptSetGitCheckout({
  repo: "https://github.com/dwjohnston/thunderjar.git",
  tag: "thunderjar/promptset/before-humans-md-2026-11-26",
});

const HUMANS = `grep -E '(^|/)HUMANS\\.md$' | grep -v '^src/gauntlet/' || true`;

export default declarePromptSet({
  ...checkout,
  applyParameter: (config, ctx) => `${checkout.applyParameter(config, ctx)}
RUN cd /workspace \\
  && { git ls-files | ${HUMANS}; } > /tmp/humans-old \\
  && { git ls-tree -r --name-only ${ctx.resolved} | ${HUMANS}; } > /tmp/humans-new \\
  && if [ -s /tmp/humans-old ]; then git rm --quiet --pathspec-from-file=/tmp/humans-old; fi \\
  && if [ -s /tmp/humans-new ]; then git checkout --quiet ${ctx.resolved} --pathspec-from-file=/tmp/humans-new; fi \\
  && rm /tmp/humans-old /tmp/humans-new \\
  && git commit --quiet --allow-empty -m "Thunderjar: apply promptSet (HUMANS.md)"`,
});
