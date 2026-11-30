import { ANTHROPIC, opencode } from "thunderjar";

// OpenCode on Anthropic's own API, with OpenCode's Anthropic package. It needs only
// ANTHROPIC_API_KEY, and names its models "anthropic/" plus Anthropic's ID, e.g.
// "anthropic-opencode/anthropic/claude-sonnet-5-5".
export default opencode({
  version: "1.19.5",
  provider: ANTHROPIC,
  models: {
    "anthropic/claude-haiku-5-5": [],
    "anthropic/claude-sonnet-5-5": [],
  },
});
