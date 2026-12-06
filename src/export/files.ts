/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Model: Claude
 * Session Id: session_01LCLeLkGEjKg1CyLY5YY6bJ
 * Supervising engineer: Claude
 *
 *
 * Humans: add your notes here
 *
 *
 */
// Helpers that return Dockerfile fragments writing the files a run needs into the prerun image.
// Each is shorthand for a `COPY <<'EOF' <path>` heredoc, so the Dockerfile shows exactly what's
// written. Running an iteration is then `sh /thunderjar/thunderjar-run.sh`, and nothing else:
//
//   /thunderjar/thunderjar-run.sh   runs the agent: written by the harness, e.g. writeRunScript
//   /thunderjar/model.txt           the model ID: written by the harness, e.g. writeModel
//   /thunderjar/prompt.txt          the prompt: written by the initial prompt, e.g. writePrompt
//   /thunderjar/result.json         the agent's result: left by the run script, as it runs
//
// COPY makes these files as root, readable by anyone. The run script runs as the image's user, in
// the image's working directory, so the agent writes its result to a folder that user owns.

/**
 * @docs
 * @kind heading
 * @name Fragment helpers
 * @description
 * Functions that return a Dockerfile fragment, for an `applyParameter` you write by hand. Each
 * writes a file into the image with a `COPY` heredoc, so the Dockerfile shows exactly what's
 * written. Join several with `"\n"`.
 *
 * ```ts
 * import { declareInitialPrompt, writePrompt } from "thunderjar";
 *
 * export default declareInitialPrompt({
 *   applyParameter: () => writePrompt("Create isPrime.ts, exporting isPrime(n: number): boolean, and implement it."),
 * });
 * ```
 *
 * [Presets](/configuration/reference/presets/harness-models) are built from them.
 */

export const RUN_SCRIPT_PATH = "/thunderjar/thunderjar-run.sh";

export const MODEL_PATH = "/thunderjar/model.txt";

export const PROMPT_PATH = "/thunderjar/prompt.txt";

/** Where the run script must leave the agent's result, for `collectReply` and `collectTokenCosts`. */
export const RESULT_PATH = "/thunderjar/result.json";

/**
 * Where a run script may have the agent write its usage statistics, for an agent that writes them
 * apart from its result, as Copilot does.
 */
export const USAGE_PATH = "/tmp/copilot-usage.json";

/** A heredoc delimiter that isn't a line of `contents`. */
function delimiterFor(contents: string): string {
  const lines = new Set(contents.split("\n"));
  let delimiter = "THUNDERJAR_EOF";
  for (let i = 1; lines.has(delimiter); i++) delimiter = `THUNDERJAR_EOF_${i}`;
  return delimiter;
}

/**
 * @docs
 * @name writeFile
 * @type {(path: string, contents: string, options?: { executable?: boolean }) => string}
 * @description
 * A fragment that writes `contents` to `path` in the image, as is: no variable is expanded. A
 * heredoc ends its last line, so the file ends with a newline, added if `contents` has none.
 * `executable` makes it executable by anyone.
 *
 * ```ts
 * writeFile("/workspace/.env", "NODE_ENV=test")
 * ```
 *
 * ```dockerfile
 * COPY <<'THUNDERJAR_EOF' /workspace/.env
 * NODE_ENV=test
 * THUNDERJAR_EOF
 * ```
 */
export function writeFile(path: string, contents: string, { executable = false }: { executable?: boolean } = {}): string {
  const delimiter = delimiterFor(contents);
  const body = contents.endsWith("\n") ? contents : `${contents}\n`;
  return `COPY ${executable ? "--chmod=755 " : ""}<<'${delimiter}' ${path}\n${body}${delimiter}`;
}

/**
 * @docs
 * @name writePrompt
 * @type {(prompt: string) => string}
 * @description
 * An initial prompt's fragment: writes `prompt` to `/thunderjar/prompt.txt`, for the run script to
 * pass to the agent, e.g. as `"$(cat /thunderjar/prompt.txt)"`, which drops the final newline.
 *
 * ```ts
 * writePrompt("Create isPrime.ts.")
 * ```
 *
 * ```dockerfile
 * COPY <<'THUNDERJAR_EOF' /thunderjar/prompt.txt
 * Create isPrime.ts.
 * THUNDERJAR_EOF
 * ```
 */
export const writePrompt = (prompt: string): string => writeFile(PROMPT_PATH, prompt);

/**
 * @docs
 * @name writeModel
 * @type {(modelId: string) => string}
 * @description
 * A harness's fragment: writes `modelId` to `/thunderjar/model.txt`, for its run script to read,
 * e.g. as `--model "$(cat /thunderjar/model.txt)"`. Usually `writeModel(ctx.modelId)`.
 *
 * ```ts
 * writeModel("claude-opus-5-5")
 * ```
 *
 * ```dockerfile
 * COPY <<'THUNDERJAR_EOF' /thunderjar/model.txt
 * claude-opus-5-5
 * THUNDERJAR_EOF
 * ```
 */
export const writeModel = (modelId: string): string => writeFile(MODEL_PATH, modelId);

/**
 * @docs
 * @name writeRunScript
 * @type {(command: string) => string}
 * @description
 * A harness's fragment: writes `/thunderjar/thunderjar-run.sh`, running `command` with `sh`, in
 * the image's working directory. `command` must leave the agent's result at `/thunderjar/result.json`.
 *
 * ```ts
 * writeRunScript(`my-agent --prompt "$(cat /thunderjar/prompt.txt)" > /thunderjar/result.json`)
 * ```
 *
 * ```dockerfile
 * COPY --chmod=755 <<'THUNDERJAR_EOF' /thunderjar/thunderjar-run.sh
 * #!/bin/sh
 * my-agent --prompt "$(cat /thunderjar/prompt.txt)" > /thunderjar/result.json
 * THUNDERJAR_EOF
 * ```
 */
export const writeRunScript = (command: string): string => writeFile(RUN_SCRIPT_PATH, `#!/bin/sh\n${command}`, { executable: true });
