<!-- AI-generated draft, from src/export/harnessOptions.ts and the harness presets in src/export/harness/. -->
# Providers

<AiPlaceholder />

By default, a harness preset sends its requests to the harness's own provider: Claude Code to Anthropic, Copilot to GitHub, OpenCode to OpenCode Zen. Pass `provider` to send them somewhere else, e.g. to run every harness on OpenRouter with one key.

```ts
import { OPENROUTER, claudeCode, declareHarness } from "thunderjar";

export default declareHarness(
  claudeCode({
    version: "2.1.311",
    provider: OPENROUTER,
    models: { "anthropic/claude-opus-5.5": [] },
  }),
);
```

With a `provider`:

- **`models` is required**, by the provider's own model IDs. The preset's default models are its own provider's.
- **The harness needs only the provider's key.** The preset's `requiredEnv` becomes `[provider.apiKeyEnv]`, e.g. `OPENROUTER_API_KEY`.

## Built-in providers

Both are exported by `thunderjar`.

| Provider | Key | API |
| --- | --- | --- |
| `OPENROUTER` | `OPENROUTER_API_KEY` | OpenAI-compatible |
| `ANTHROPIC` | `ANTHROPIC_API_KEY` | Anthropic's Messages API |

## Your own provider

A provider is a plain object:

```ts
import { claudeCode, declareHarness, type Provider } from "thunderjar";

const GATEWAY: Provider = {
  name: "Gateway",                       // optional, shown by harnesses that show one
  baseUrl: "https://gateway.example.com/v1",
  apiKeyEnv: "GATEWAY_API_KEY",          // passed into the container by name
  // api: "anthropic",                   // only if it speaks Anthropic's Messages API
};

export default declareHarness(
  claudeCode({ version: "2.1.311", provider: GATEWAY, models: { "claude-opus-5-5": [] } }),
);
```

## How each preset uses it

| Preset | How it's pointed at the provider | Model IDs |
| --- | --- | --- |
| `claudeCode` | `ANTHROPIC_BASE_URL`, and the key as `ANTHROPIC_API_KEY` for an `api: "anthropic"` provider, otherwise as `ANTHROPIC_AUTH_TOKEN` | The provider's, e.g. `anthropic/claude-opus-5.5` |
| `copilot` | BYOK mode, through `COPILOT_PROVIDER_*` variables. It uses the Responses API for OpenAI's models and Chat Completions for the rest; a model's `wireApi` setting overrides that. | The provider's, e.g. `openai/gpt-5.5` |
| `opencode` | A provider entry in OpenCode's config, named by the model ID's first part | OpenCode's form, provider first, e.g. `openrouter/openai/gpt-5.5` |

Copilot's `wireApi` can be a variant, to compare the two:

```ts
export default declareHarness(
  copilot({
    version: "1.0.105",
    provider: OPENROUTER,
    models: { "openai/gpt-5.5": [{ wireApi: { values: ["responses", "chat"] } }] },
  }),
);
```

See also: [Harness models presets](../presets/harness-models).
