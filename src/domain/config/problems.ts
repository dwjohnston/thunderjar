// What is wrong with a project's `.thunderjar/` folder, as the CLI reports it.
import { FOLDER } from "./projectLayout.ts";

/**
 * Problems with the project's `.thunderjar/` folder, one line each: the CLI prints each as
 * `Error: <problem>` and exits 1.
 */
export class ConfigError extends Error {
  readonly problems: string[];

  constructor(...problems: string[]) {
    super(problems.join("\n"));
    this.problems = problems;
  }
}

/** A problem in the file `<root>/<file>`, with the field of it that's wrong, if any. */
export type Problem = { file: string; field?: string; message: string };

/** `problems` as one ConfigError, each naming its file relative to the project, e.g. `.thunderjar/test-cases/example.ts`. */
export function problemsError(problems: Problem[]): ConfigError {
  return new ConfigError(
    ...problems.map(({ file, field, message }) => `${FOLDER}/${file}: ${field ? `${field}: ` : ""}${message}`),
  );
}
