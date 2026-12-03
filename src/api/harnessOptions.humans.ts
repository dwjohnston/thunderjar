/**
 * Maintained by humans: the options every harness preset takes, and their docs. Don't change this
 * file; change the presets, which must match it.
 */
import type { HarnessModels, RequiredEnv, SettingValue } from "./declarations.ts";
import type { CommandContext, Provider } from "./harnessOptions.ts";

/**
 * @docs
 * @kind preset
 * @name Options every harness preset takes
 * @section declareHarness
 * @description
 * `claudeCode`, `copilot` and `opencode` all take these.
 */
export type HelperOptions<M = HarnessModels, S = Record<string, SettingValue>> = {
  /**
   * @docs
   * @name version
   * @type {string}
   * @description
   * The version of the harnes to install, e.g. `"2.1.311"`.
   */
  version: string;
  /**
   * @docs
   * @name command
   * @type {(ctx: CommandContext) => string}
   * @default the helper's own
   * @description
   * The command the run script runs, given the model ID and its settings, the version, the files to
   * read and write, and the provider. It's written into the image as the run script, which must
   * read the prompt and model from their files and write the result file, e.g. for Claude Code:
   *
   * ```ts
   * command: (ctx) =>
   *   `MAX_THINKING_TOKENS=8000 claude -p "$(cat ${ctx.paths.prompt})" --model "$(cat ${ctx.paths.model})"` +
   *   ` --output-format json --dangerously-skip-permissions > ${ctx.paths.result}`,
   * ```
   */
  command?: (ctx: CommandContext<S>) => string;
  /**
   * @docs
   * @name requiredEnv
   * @type {(string | { oneOf: string[] })[]}
   * @default the provider's key, or the agent's own
   * @description
   * The environment variables the harness needs, as `declareHarness`'s `requiredEnv`: each by name,
   * or `{ oneOf: [...] }` for any one of several.
   */
  requiredEnv?: RequiredEnv[];
} & ProviderAndModels<M>;

/**
 * A helper's `provider` and `models`: with no provider, the harnesses's own, and `models` defaults to
 * its own IDs. With one, `models` is required, as the defaults wouldn't be the provider's IDs.
 */
export type ProviderAndModels<M = HarnessModels> =
  | {
    /** The agent's own provider. */
    provider?: undefined;
    /** The models it runs, as `declareHarness`'s `models`. By default, the helper's own list. */
    models?: M;
  }
  | {
    /**
     * @docs
     * @name provider
     * @type {{ baseUrl: string; apiKeyEnv: string; name?: string; api?: "anthropic" }}
     * @default the agent's own
     * @description
     * Another model provider, e.g. `OPENROUTER` or `ANTHROPIC`, both exported by `thunderjar`: its
     * API's address, and the environment variable that holds its key. The agent then needs only
     * that key.
     */
    provider: Provider;
    /**
     * @docs
     * @name models
     * @type {Record<string, ModelSetting[]>}
     * @default the helper's own list
     * @description
     * The models it runs, as `declareHarness`'s `models`: each model ID, and its settings, e.g.
     * `{ "claude-opus-5-5": [{ effort: { values: ["low", "high"] } }] }`. Required with a
     * `provider`, by the provider's IDs, as the defaults are the agent's own provider's.
     */
    models: M;
  };
