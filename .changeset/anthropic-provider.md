---
"thunderjar": patch
---

Add an `ANTHROPIC` provider, for running Copilot, OpenCode and Claude Code on Anthropic's own API with `ANTHROPIC_API_KEY`. A `Provider` takes `api: "anthropic"` to say it speaks Anthropic's Messages API. `codex()` refuses one, as Codex speaks only the Responses API.
