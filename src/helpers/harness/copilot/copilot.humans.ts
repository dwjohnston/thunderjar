/**
 * Maintained by humans: the copilot preset's signature and its docs. Don't change this file; change
 * copilot.ts, which must match it.
 */
import type { HarnessDeclaration } from "../../../api/declarations.ts";
import type { HelperOptions } from "../../../api/harnessOptions.ts";

/** What `copilot` gets. */
export type CopilotOptions = HelperOptions;

/**
 * @docs
 * @kind preset
 * @name copilot
 * @section declareHarness
 * @description
 * A complete harness declaration for GitHub Copilot CLI.
 *
 * It needs `COPILOT_GITHUB_TOKEN`, a GitHub token with Copilot access.
 *
 * ```ts
 * // harnessModels/copilot-1.0.105/index.ts
 * export default declareHarness(copilot({ version: "1.0.105" }));
 * ```
 *
 * Alternative [providers](/configuration/reference/harness-models/providers) can be used:
 *
 * ```ts
 * export default declareHarness(
 *   copilot({
 *     version: "1.0.105",
 *     provider: OPENROUTER,
 *     models: {
 *       "openai/gpt-5.5": [{ wireApi: { values: ["responses", "chat"] } }],
 *       "anthropic/claude-haiku-5.5": [],
 *     },
 *   }),
 * );
 * ```
 */
export type Copilot = (options: CopilotOptions) => HarnessDeclaration<undefined, undefined>;
