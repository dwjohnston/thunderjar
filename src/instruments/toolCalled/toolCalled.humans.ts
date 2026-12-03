/**
 * Maintained by humans: the `toolCalled` instrument's config, value and docs. Don't change this
 * file; change the instrument, which must match it.
 */
/**
 * @docs
 * @kind preset
 * @name toolCalled
 * @section declareMeasurement
 * @description
 * How many tool calls the harness made of each of `tools`, e.g. `{ shell: 4, Read: 2 }`.
 *
 * Relies on the harness's [collectToolCalls](/configuration/reference/harness-models#collecttoolcalls).
 * A run whose harness has none, or whose tool calls can't be read, is skipped.
 *
 * A metric needs a `score` of its own.
 *
 * **Value:** `Record<string, number>`
 *
 * ```ts
 * export default declareMeasurement({
 *   instrument: "toolCalled",
 *   config: { tools: ["shell", "web"] },
 *   metrics: { searchedWeb: { score: (v) => (v.web ?? 0) > 0, stat: "rate" } },
 * });
 * ```
 */
/**
 * @docs
 * @name tools
 * @type {string[]}
 * @description
 * Each a `ToolKind` every harness shares, e.g. `shell` or `read`, or a harness's own tool name,
 * e.g. Claude Code's `Read`, which only that harness's runs count.
 */
export type ToolCalledConfig = { tools: string[] };

export type ToolCalledValue = Record<string, number>;
