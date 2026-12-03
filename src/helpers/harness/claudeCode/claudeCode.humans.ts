/**
 * Maintained by humans: the claudeCode preset's signature and its docs. Don't change this file; change
 * claudeCode.ts, which must match it.
 */
import type { HarnessDeclaration } from "../../../api/declarations.ts";
import type { HelperOptions } from "../../../api/harnessOptions.ts";

export type ClaudeCodeOptions = HelperOptions;

/**
 * @docs
 * @kind preset
 * @name claudeCode
 * @section declareHarness
 * @description
 * A complete harness declaration for Claude Code.
 *
 * It needs `CLAUDE_CODE_OAUTH_TOKEN` or `ANTHROPIC_API_KEY`.
 *
 * ```ts
 * // harnessModels/claude-code-2.1.311/index.ts
 * export default declareHarness(claudeCode({ version: "2.1.311" }));
 * ```
 *
 * Alternative [providers](/configuration/reference/harness-models/providers) can be used:
 *
 * ```ts
 * export default declareHarness(
 *   claudeCode({
 *     version: "2.1.311",
 *     provider: OPENROUTER,
 *     models: {
 *       "anthropic/claude-opus-5.5": [{ effort: { values: ["low", "high"] } }, { thinkingTokens: { values: [8000, 32000] } }],
 *     },
 *     command: (ctx) => `MAX_THINKING_TOKENS=${ctx.model.thinkingTokens} ${CLAUDE_CODE_COMMAND(ctx)}`,
 *   }),
 * );
 * ```
 */
export type ClaudeCode = (options: ClaudeCodeOptions) => HarnessDeclaration<undefined, undefined>;
