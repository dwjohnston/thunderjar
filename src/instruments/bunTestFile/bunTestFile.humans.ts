/**
 * Maintained by humans: the `bunTestFile` instrument's config, value and docs. Don't change this
 * file; change the instrument, which must match it.
 */
/**
 * @docs
 * @kind preset
 * @name bunTestFile
 * @section declareMeasurement
 * @description
 * How many tests pass, of all of them, when `test` is run with `bun test` against each file
 * matching `subject`. The test finds the subject's absolute path in `Bun.env.THUNDERJAR_SUBJECT`.
 * `total` counts skipped and failed tests too. By default a metric's score is the pass rate,
 * `passed / total`, and a run of no tests doesn't apply.
 *
 * **Value:** `{ passed: number; total: number }`
 *
 * **Default score:** `passed / total`
 *
 * ```ts
 * export default declareMeasurement({
 *   instrument: "bunTestFile",
 *   config: { subject: "isPrime.ts", test: "./isPrime.test.ts" },
 *   metrics: { passRate: { stat: "mean", better: "higher" } },
 * });
 * ```
 */
/**
 * @docs
 * @name subject
 * @type {string}
 * @description
 * A glob of the files to test.
 */
/**
 * @docs
 * @name test
 * @type {string}
 * @description
 * A Bun test file, relative to the measurement's file.
 */
export type BunTestFileConfig = { subject: string; test: string };

export type BunTestFileValue = { passed: number; total: number };
