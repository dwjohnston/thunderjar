// Type tests of the names the harness helpers give on Anthropic's own API, as `thunderjar generate`
// wrote them to project/.thunderjar/_generated/. Checked by src/testing/scenarios.typecheck.test.ts,
// not run for behaviour: every `@ts-expect-error` must be a real error, and every other line must compile.
import { describe, it } from "bun:test";

function assertType<T>(_value: T) { }

describe("copilot(), on Anthropic's own API (anthropic-copilot)", () => {
  it("names its models by Anthropic's IDs", () => {
    assertType<HarnessModelName>("anthropic-copilot/claude-haiku-5-5");
    assertType<HarnessModelName>("anthropic-copilot/claude-sonnet-5-5");
  });

  it("names no other model", () => {
    // @ts-expect-error - OpenRouter's ID for the model, not Anthropic's
    assertType<HarnessModelName>("anthropic-copilot/anthropic/claude-haiku-5.5");
    // @ts-expect-error - not an Anthropic model
    assertType<HarnessModelName>("anthropic-copilot/openai/gpt-5.5");
    // @ts-expect-error - an Anthropic model it doesn't declare
    assertType<HarnessModelName>("anthropic-copilot/claude-opus-5-5");
  });
});

describe("opencode(), on Anthropic's own API (anthropic-opencode)", () => {
  it("names its models as anthropic/ plus Anthropic's IDs", () => {
    assertType<HarnessModelName>("anthropic-opencode/anthropic/claude-haiku-5-5");
    assertType<HarnessModelName>("anthropic-opencode/anthropic/claude-sonnet-5-5");
  });

  it("names no other model", () => {
    // @ts-expect-error - without the anthropic/ provider part
    assertType<HarnessModelName>("anthropic-opencode/claude-haiku-5-5");
    // @ts-expect-error - OpenRouter's ID for the model, not Anthropic's
    assertType<HarnessModelName>("anthropic-opencode/openrouter/anthropic/claude-haiku-5.5");
    // @ts-expect-error - not an Anthropic model
    assertType<HarnessModelName>("anthropic-opencode/openrouter/openai/gpt-5.5");
    // @ts-expect-error - an Anthropic model it doesn't declare
    assertType<HarnessModelName>("anthropic-opencode/anthropic/claude-opus-5-5");
  });
});
