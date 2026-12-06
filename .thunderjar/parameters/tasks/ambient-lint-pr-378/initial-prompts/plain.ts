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

import { declareInitialPrompt, writePrompt } from "thunderjar";

// A reconstruction: PR #378's original prompt wasn't kept.
const PROMPT = `Add linting that prevents ambient non-determinism.

Code in src/, outside src/services, src/log and src/cli/index.ts, shouldn't reach the clock, randomness, env, files, shell, network or stdio directly: it should take an injected service instead. Test code is exempt.

\`bun run lint\` should fail on new violations. Files that violate today can be listed as exceptions, so lint passes now. Commit when done.`;

export default declareInitialPrompt({
  applyParameter: () => writePrompt(PROMPT),
  timeoutSeconds: 3600,
});
