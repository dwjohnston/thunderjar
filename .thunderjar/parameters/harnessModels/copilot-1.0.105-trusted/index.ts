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

import { COPILOT_COMMAND, copilot, OPENROUTER } from "thunderjar";

// copilot-1.0.105, with the working directory trusted. In -p mode Copilot loads a repository's
// hooks, skills, plugins and MCP servers only from a trusted folder. COPILOT_ALLOW_ALL=true, exactly
// "true", trusts the working directory without a prompt: see `copilot help environment`.
// It needs OPENROUTER_API_KEY. A test case names a model by its OpenRouter ID, e.g. "copilot-1.0.105-trusted/anthropic/claude-haiku-5.5".
export default copilot({
  version: "1.0.105",
  provider: OPENROUTER,
  command: (ctx) => `COPILOT_ALLOW_ALL=true ${COPILOT_COMMAND(ctx)}`,
  models: {
    "anthropic/claude-haiku-5.5": [],
    "anthropic/claude-sonnet-5.5": [],
  },
});
