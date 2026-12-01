/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Session Id: 448ba30c-26e3-4f56-9055-ef4ad6a74594
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

import { ANTHROPIC, copilot } from "thunderjar";

// GitHub Copilot CLI, in BYOK mode on Anthropic's own API, not OpenRouter. It needs ANTHROPIC_API_KEY.
// A test case names a model it declares, by its Anthropic ID, e.g. "anthropic-copilot/claude-sonnet-5-5".
export default copilot({
  version: "1.0.105",
  provider: ANTHROPIC,
  models: {
    "claude-haiku-5-5": [],
    "claude-sonnet-5-5": [],
    "claude-opus-5-5": [],
  },
});
