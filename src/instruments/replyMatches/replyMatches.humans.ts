/**
 * Maintained by humans: the `replyMatches` instrument's config, value and docs. Don't change this
 * file; change the instrument, which must match it.
 */
/**
 * @docs
 * @kind preset
 * @name replyMatches
 * @section declareMeasurement
 * @description
 * Whether the harness's reply matches `pattern`.
 *
 * **Value:** `boolean`
 *
 * ```ts
 * export default declareMeasurement({
 *   instrument: "replyMatches",
 *   config: { pattern: "isPrime" },
 *   metrics: { mentions: { stat: "rate" } },
 * });
 * ```
 *
 * The harness replies:
 *
 * ```md
 * I added `isPrime` to `src/math.ts`, with tests for 2, 7 and 9.
 * ```
 *
 * The reply matches `isPrime`, so the value is `true`.
 */
/**
 * @docs
 * @name pattern
 * @type {string}
 * @description
 * A JavaScript regular expression.
 */
/**
 * @docs
 * @name turn
 * @type {number}
 * @default the last
 * @description
 * Which turn's reply, counting from 1, of an initial prompt of several turns.
 */
export type ReplyMatchesConfig = { pattern: string; turn?: number };

export type ReplyMatchesValue = boolean;
