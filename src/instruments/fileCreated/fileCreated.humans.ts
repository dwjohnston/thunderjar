/**
 * Maintained by humans: the `fileCreated` instrument's config, value and docs. Don't change this
 * file; change the instrument, which must match it.
 */
/**
 * @docs
 * @kind preset
 * @name fileCreated
 * @section declareMeasurement
 * @description
 * Whether the harness left a file matching `glob`.
 *
 * **Value:** `boolean`
 *
 * ```ts
 * export default declareMeasurement({
 *   instrument: "fileCreated",
 *   config: { glob: "isPrime.ts" },
 *   metrics: { created: { stat: "rate", better: "higher" } },
 * });
 * ```
 */
/**
 * @docs
 * @name glob
 * @type {string}
 * @description
 * A glob, relative to the workspace, e.g. `"src/**\/*.test.ts"`.
 */
export type FileCreatedConfig = { glob: string };

export type FileCreatedValue = boolean;
