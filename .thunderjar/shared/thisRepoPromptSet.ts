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

import { declarePromptSet, promptSetGitCheckout, type PromptSetDeclaration, type PromptSetGitCheckoutConfig } from "thunderjar";

// This repository's prompt files at a tag, in place of the code state's: promptSetGitCheckout, plus
// the HUMANS.md files, which it doesn't swap. Our AGENTS.md files start with @HUMANS.md, so without
// them the agent would get one ref's AGENTS.md and another's HUMANS.md, or none.
//
// HUMANS.md files in src/gauntlet are left alone: they're part of the challenges.
//
//   export default declarePromptSet(thisRepoPromptSet("thunderjar/promptset/current-2026-12-03"));
const REPO = "https://github.com/dwjohnston/thunderjar.git";

const HUMANS = `grep -E '(^|/)HUMANS\\.md$' | grep -v '^src/gauntlet/' || true`;

export function thisRepoPromptSet(tag: string): PromptSetDeclaration<PromptSetGitCheckoutConfig, string> {
  const checkout = promptSetGitCheckout({ repo: REPO, tag });
  const swapPromptFiles = checkout.applyParameter!;
  return declarePromptSet<PromptSetGitCheckoutConfig, string>({
    config: checkout.config!,
    resolve: checkout.resolve!,
    // swapPromptFiles has fetched the commit by then.
    applyParameter: (config, ctx) => `${swapPromptFiles(config, ctx)}
RUN cd /workspace \\
  && { git ls-files | ${HUMANS}; } > /tmp/humans-old \\
  && { git ls-tree -r --name-only ${ctx.resolved} | ${HUMANS}; } > /tmp/humans-new \\
  && if [ -s /tmp/humans-old ]; then git rm --quiet --pathspec-from-file=/tmp/humans-old; fi \\
  && if [ -s /tmp/humans-new ]; then git checkout --quiet ${ctx.resolved} --pathspec-from-file=/tmp/humans-new; fi \\
  && rm /tmp/humans-old /tmp/humans-new \\
  && git commit --quiet --allow-empty -m "Thunderjar: apply promptSet (HUMANS.md)"`,
  });
}
