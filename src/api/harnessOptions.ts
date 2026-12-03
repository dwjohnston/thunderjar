/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Session Id: session_01LCLeLiFLaxJLiUMbmTp2fu
 * Supervising engineer: David Johnston
 *
 *
 * Humans: add your notes here
 *
 *
 */
// The options every out-of-the-box harness helper shares: `provider`, where the agent sends its
// requests, and `command`, a function of `CommandContext` that gives the run script's command.
import type { HarnessModels, RequiredEnv, SettingValue } from "./declarations.ts";
import { MODEL_PATH, PROMPT_PATH, RESULT_PATH, USAGE_PATH } from "./files.ts";

/** A model provider other than the agent's own: its API's address, and the variable that holds its key. */
export type Provider = {
  /** The API's address, e.g. `"https://openrouter.ai/api/v1"`. */
  baseUrl: string;
  /** The environment variable that holds its key, e.g. `"OPENROUTER_API_KEY"`. Passed into the agent's container by name. */
  apiKeyEnv: string;
  /** Its display name, for an agent that shows one, e.g. `"OpenRouter"`. By default, from its host. */
  name?: string;
  /** The API it speaks: `"anthropic"` for Anthropic's Messages API. By default, OpenAI-compatible. */
  api?: "anthropic";
};

/** OpenRouter, by its OpenAI-compatible address. Each helper adapts it to the API its agent speaks. */
export const OPENROUTER = { name: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", apiKeyEnv: "OPENROUTER_API_KEY" } as const satisfies Provider;

/** Anthropic, on its own Messages API. */
export const ANTHROPIC = { name: "Anthropic", baseUrl: "https://api.anthropic.com/v1", apiKeyEnv: "ANTHROPIC_API_KEY", api: "anthropic" } as const satisfies Provider;

/** A provider's address without its trailing `/v1`, as agents that add it themselves take it. */
export const withoutV1 = (baseUrl: string) => baseUrl.replace(/\/v1\/?$/, "");

/** The API an agent speaks to its provider: Anthropic's Messages, OpenAI's Responses, or Chat Completions. */
export type WireApi = "anthropic" | "responses" | "chat";

/** A provider as a helper gives it to `command`: `baseUrl` as its agent takes it, and the API it speaks. */
export type CommandProvider = Provider & { wireApi: WireApi };

/** The files a run script reads and writes. */
export type CommandPaths = { prompt: string; model: string; result: string; usage: string };

export const COMMAND_PATHS: CommandPaths = { prompt: PROMPT_PATH, model: MODEL_PATH, result: RESULT_PATH, usage: USAGE_PATH };

/** What a helper's `command` gets. */
export type CommandContext<S = Record<string, SettingValue>> = {
  /** The model ID, as the agent takes it, e.g. `"claude-haiku-5-5"`. */
  modelId: string;
  /** The model's settings, with each variant's value the pair names, e.g. `{ effort: "high" }`. */
  model: S;
  /** The agent's version, e.g. `"2.1.311"`. */
  version: string;
  paths: CommandPaths;
  /** The provider, or undefined for the agent's own. */
  provider: CommandProvider | undefined;
};

/** A variable's value, read from another variable when the run script runs, e.g. `envRef("OPENROUTER_API_KEY")`. */
export type EnvRef = { env: string };

export const envRef = (name: string): EnvRef => ({ env: name });

/** Characters a value may hold and still go unquoted. */
const SAFE = /^[A-Za-z0-9_./:@%+=,-]+$/;

const quote = (value: string) => (SAFE.test(value) ? value : `'${value.replaceAll("'", `'\\''`)}'`);

/**
 * Shell variable assignments, for the start of a command, e.g. `A=1 B="$KEY"`. A literal is
 * single-quoted unless it's safe as is. An `EnvRef` reads its variable when the command runs.
 */
export function envAssignments(vars: Record<string, string | EnvRef>): string {
  return Object.entries(vars)
    .map(([name, value]) => `${name}=${typeof value === "string" ? quote(value) : `"$${value.env}"`}`)
    .join(" ");
}

/** `value` single-quoted for the shell, whatever it holds. */
export const shellQuote = (value: string): string => `'${value.replaceAll("'", `'\\''`)}'`;

/**
 * A short name for the provider at `baseUrl`, from its host: the label before the top-level
 * domain, e.g. `openrouter` for `https://openrouter.ai/api/v1`.
 */
export function providerId(baseUrl: string): string {
  const labels = new URL(baseUrl).hostname.split(".");
  return (labels.length > 1 ? labels[labels.length - 2] : labels[0]) ?? "provider";
}

/**
 * @docs
 * @kind helper
 * @name Options every harness helper takes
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
   * The version of the agent to install, e.g. `"2.1.311"`.
   */
  version: string;
  /**
   * @docs
   * @name command
   * @type {(ctx: CommandContext) => string}
   * @default the helper's own
   * @description
   * The command the run script runs, given the model ID and its settings, the version, the files to
   * read and write, and the provider. Wrap the helper's own to add to it, e.g.
   * `` (ctx) => `MAX_THINKING_TOKENS=8000 ${CLAUDE_CODE_COMMAND(ctx)}` ``.
   */
  command?: (ctx: CommandContext<S>) => string;
  /**
   * @docs
   * @name requiredEnv
   * @type {(string | { oneOf: string[] })[]}
   * @default the provider's key, or the agent's own
   * @description
   * The environment variables the agent needs, as `declareHarness`'s `requiredEnv`: each by name,
   * or `{ oneOf: [...] }` for any one of several.
   */
  requiredEnv?: RequiredEnv[];
} & ProviderAndModels<M>;

/**
 * A helper's `provider` and `models`: with no provider, the agent's own, and `models` defaults to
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

