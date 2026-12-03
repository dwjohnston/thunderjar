/**
 * Maintained by humans: the `skillInvoked` instrument's config, value and docs. Don't change this
 * file; change the instrument, which must match it.
 */
/**
 * @docs
 * @kind preset
 * @name skillInvoked
 * @section declareMeasurement
 * @description
 * Whether the harness invoked each of `skills`, e.g. `{ "tj-test-case": true, "tj-general": false }`.
 *
 * Relies on the harness's [collectSkillsInvoked](/configuration/reference/harness-models#collectskillsinvoked).
 * A run whose harness has none, or whose skills can't be read, is skipped.
 *
 * A metric needs a `score` of its own.
 *
 * **Value:** `Record<string, boolean>`
 *
 * ```ts
 * export default declareMeasurement({
 *   instrument: "skillInvoked",
 *   config: { skills: ["tdd"] },
 *   metrics: { usedTdd: { score: (v) => v.tdd, stat: "rate", better: "higher" } },
 * });
 * ```
 */
/**
 * @docs
 * @name skills
 * @type {string[]}
 * @description
 * Skills' names.
 */
export type SkillInvokedConfig = { skills: string[] };

export type SkillInvokedValue = Record<string, boolean>;
