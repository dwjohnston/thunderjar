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

import { ANTHROPIC, opencode } from "thunderjar";

// OpenCode on Anthropic's own API, not OpenRouter, set up with OpenCode's Anthropic package. It
// needs ANTHROPIC_API_KEY.
// A test case names a model it declares, as "anthropic/" plus its Anthropic ID, e.g. "anthropic-opencode/anthropic/claude-sonnet-5-5".
export default opencode({
  version: "1.19.5",
  provider: ANTHROPIC,
  models: {
    "anthropic/claude-haiku-5-5": [],
    "anthropic/claude-sonnet-5-5": [],
    "anthropic/claude-opus-5-5": [],
  },
});
