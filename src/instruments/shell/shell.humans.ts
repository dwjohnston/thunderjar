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
 * measurement container, in `workdir`, so it can use whatever the image has installed. By default a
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
