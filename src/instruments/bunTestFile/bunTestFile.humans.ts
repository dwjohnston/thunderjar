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
 * Run a bun test file. The instrument will set a `THUNDERJAR_SUBJECT` env var, that the test should use to access the file under test. 
 * 
 *
 * **Value:** `{ passed: number; total: number }`
 *
 * **Default score:** `passed / total`
 *
 * ```ts
 * // .thunderjar/parameters/tasks/is-prime/measurements/passRate.ts
 * export default declareMeasurement({
 *   instrument: "bunTestFile",
 *   config: { subject: "isPrime.ts", test: "./isPrime.test.ts" },
 *   metrics: { passRate: { stat: "mean", better: "higher" } },
 * });
 * ```
 *
 * ```ts
 * // .thunderjar/parameters/tasks/is-prime/measurements/isPrime.test.ts
 * import { expect, test } from "bun:test";
 *
 * const { isPrime } = await import(Bun.env.THUNDERJAR_SUBJECT!);
 *
 * test("2 is prime", () => expect(isPrime(2)).toBe(true));
 * test("7 is prime", () => expect(isPrime(7)).toBe(true));
 * test("9 isn't prime", () => expect(isPrime(9)).toBe(false));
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
/**
 * @docs
 * @name files
 * @type {string[]}
 * @description
 * Optional. Other files the test imports, relative to the measurement's file. Each is written beside the test, so the test imports it by name, e.g. `./cases.ts`.
 */
export type BunTestFileConfig = { subject: string; test: string; files?: string[] };

export type BunTestFileValue = { passed: number; total: number };
