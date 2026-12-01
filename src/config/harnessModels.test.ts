import { describe, expect, test } from "bun:test";
import { modelVariants, splitPair } from "./harnessModels.ts";

describe("modelVariants", () => {
  test("a model without settings makes its ID alone", () => {
    expect(modelVariants("openai/gpt-5.5", [])).toEqual([{ name: "openai/gpt-5.5", modelId: "openai/gpt-5.5", model: {} }]);
  });

  test("fixed settings add no part; variant settings make their cross product, parts in array order", () => {
    const variants = modelVariants("m", [{ effort: { values: ["low", "high"] } }, { mode: "fast" }, { thinkingTokens: { values: [8000, 32000] } }]);

    expect(variants).toEqual([
      { name: "m/low/8000", modelId: "m", model: { effort: "low", mode: "fast", thinkingTokens: 8000 } },
      { name: "m/low/32000", modelId: "m", model: { effort: "low", mode: "fast", thinkingTokens: 32000 } },
      { name: "m/high/8000", modelId: "m", model: { effort: "high", mode: "fast", thinkingTokens: 8000 } },
      { name: "m/high/32000", modelId: "m", model: { effort: "high", mode: "fast", thinkingTokens: 32000 } },
    ]);
  });
});

describe("splitPair", () => {
  const models = {
    "openai/gpt-6.1": [],
    "openai/gpt-6.1/sol": [{ reasoningEffort: { values: ["low", "high"] } }],
  };

  test("takes the harness folder, then the longest declared model ID, then the variant parts", () => {
    expect(splitPair("opencode-1.19.5/openai/gpt-6.1/sol/high", models)).toEqual({
      harness: "opencode-1.19.5",
      modelId: "openai/gpt-6.1/sol",
      model: { reasoningEffort: "high" },
    });
  });

  test("names the declared models when it names none of them", () => {
    expect(splitPair("opencode-1.19.5/openai/gpt-9", models)).toEqual({
      problem: '"opencode-1.19.5/openai/gpt-9" is not a model of opencode-1.19.5. Its models: openai/gpt-6.1, openai/gpt-6.1/sol',
    });
  });

  test("names the model's names when a variant part is missing", () => {
    expect(splitPair("opencode-1.19.5/openai/gpt-6.1/sol", models)).toEqual({
      problem: '"opencode-1.19.5/openai/gpt-6.1/sol" names no reasoningEffort. Its names: openai/gpt-6.1/sol/low, openai/gpt-6.1/sol/high',
    });
  });

  test("names the model's names when a variant part is not one of its values", () => {
    expect(splitPair("opencode-1.19.5/openai/gpt-6.1/sol/xhigh", models)).toEqual({
      problem: '"opencode-1.19.5/openai/gpt-6.1/sol/xhigh": "xhigh" is not a value of reasoningEffort for openai/gpt-6.1/sol. Its names: openai/gpt-6.1/sol/low, openai/gpt-6.1/sol/high',
    });
  });
});
