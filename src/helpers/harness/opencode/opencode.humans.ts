/**
 * Maintained by humans: the opencode preset's signature and its docs. Don't change this file; change
 * opencode.ts, which must match it.
 */
import type { HarnessDeclaration } from "../../../api/declarations.ts";
import type { HelperOptions } from "../../../api/harnessOptions.ts";
import type { OpenCodeModelConfig, OpenCodeModels } from "./opencode.ts";

/** What `opencode` gets. `models` take OpenCode's own per-model config. */
export type OpenCodeOptions = HelperOptions<OpenCodeModels, OpenCodeModelConfig>;

/**
 * @docs
 * @kind preset
 * @name opencode
 * @section declareHarness
 * @description
 * A complete harness declaration for OpenCode.
 *
 * It needs `OPENCODE_API_KEY`, an OpenCode Zen key.
 *
 * ```ts
 * // harnessModels/opencode-1.19.5/index.ts
 * export default declareHarness(opencode({ version: "1.19.5" }));
 * ```
 *
 * Alternative [providers](/configuration/reference/harness-models/providers) can be used. Model IDs take OpenCode's own form, provider first:
 *
 * ```ts
 * export default declareHarness(
 *   opencode({
 *     version: "1.19.5",
 *     provider: OPENROUTER,
 *     models: { "openrouter/openai/gpt-5.5": [{ options: { reasoningEffort: { values: ["low", "high"] } } }] },
 *   }),
 * );
 * ```
 */
export type OpenCode = (options: OpenCodeOptions) => HarnessDeclaration<undefined, undefined>;
