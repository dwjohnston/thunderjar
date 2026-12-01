import { ANTHROPIC, copilot } from "thunderjar";

// GitHub Copilot CLI on Anthropic's own API, in BYOK mode. It needs only ANTHROPIC_API_KEY, and
// names its models by Anthropic's IDs, e.g. "anthropic-copilot/claude-sonnet-5-5".
export default copilot({
  version: "1.0.105",
  provider: ANTHROPIC,
  models: {
    "claude-haiku-5-5": [],
    "claude-sonnet-5-5": [],
  },
});
