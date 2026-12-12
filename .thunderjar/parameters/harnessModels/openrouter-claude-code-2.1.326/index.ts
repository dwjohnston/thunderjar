/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Session Id: d78642e2-c858-51db-bb5e-8914c72c1bfe
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

import { claudeCode, OPENROUTER } from "thunderjar";

// Claude Code on OpenRouter, not Anthropic's own API. It needs OPENROUTER_API_KEY.
// A test case names a model it declares, by its OpenRouter ID, e.g. "openrouter-claude-code-2.1.326/anthropic/claude-haiku-5.5".
export default claudeCode({
  version: "2.1.326",
  provider: OPENROUTER,
  models: {
    "anthropic/claude-haiku-5.5": [],
    "anthropic/claude-sonnet-5.5": [],
  },
});
