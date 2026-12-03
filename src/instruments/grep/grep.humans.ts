/**
 * Maintained by humans: the `grep` instrument's config, value and docs. Don't change this
 * file; change the instrument, which must match it.
 */
/**
 * @docs
 * @kind preset
 * @name grep
 * @section declareMeasurement
 * @description
 * How many lines, across the files matching `glob`, match `pattern`. Skipped when no file matches:
 * a run that left nothing to search isn't a count of 0.
 *
 * **Value:** `number`
 *
 * ```ts
 * export default declareMeasurement({
 *   instrument: "grep",
 *   config: { glob: "src/**\/*.ts", pattern: "@ts-ignore" },
 *   metrics: { tsIgnores: { stat: "mean", better: "lower" } },
 * });
 * ```
 */
/**
 * @docs
 * @name glob
 * @type {string}
 * @description
 * The files to search, e.g. `"src/**\/*.ts"`.
 */
/**
 * @docs
 * @name pattern
 * @type {string}
 * @description
 * A JavaScript regular expression, e.g. `"@ts-ignore"`.
 */
export type GrepConfig = { glob: string; pattern: string };

export type GrepValue = number;
