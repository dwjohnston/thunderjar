/**
 * Maintained by humans: the `shell` instrument's config, value and docs. Don't change this
 * file; change the instrument, which must match it.
 */
/**
 * @docs
 * @kind preset
 * @name shell
 * @section declareMeasurement
 * @description
 * What `command` did: its exit code, and its stdout, up to 64 KiB. It runs with `sh -c` in the
 * measurement container, in `workdir`. By default a
 * metric's score is whether it exited 0.
 *
 * **Value:** `{ exitCode: number; stdout: string; stdoutTruncated: boolean }`
 *
 * **Default score:** `exitCode === 0`
 *
 * ```ts
 * export default declareMeasurement({
 *   instrument: "shell",
 *   config: { command: "bunx tsc --noEmit" },
 *   metrics: { typeChecks: { stat: "rate", better: "higher" } },
 * });
 * ```
 *
 * Scoring the stdout: how many TODO comments are left in `src/`.
 *
 * ```ts
 * export default declareMeasurement({
 *   instrument: "shell",
 *   config: { command: "grep -r TODO src | wc -l" },
 *   metrics: { todos: { score: (v) => Number(v.stdout.trim()), stat: "mean", better: "lower" } },
 * });
 * ```
 */
/**
 * @docs
 * @name command
 * @type {string}
 * @description
 * Any shell command.
 */
export type ShellConfig = { command: string };

export type ShellValue = { exitCode: number; stdout: string; stdoutTruncated: boolean };
