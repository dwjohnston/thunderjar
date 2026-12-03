/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Session Id: session_01LCLeLhzk1BgPsDT4k7aD6J
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */
import { type Instrument, show } from "../instrument.ts";

/**
 * @docs
 * @kind preset
 * @name toolCalled
 * @section declareMeasurement
 * @description
 * How many tool calls the harness made of each of `tools`, e.g. `{ shell: 4, Read: 2 }`. Read by
 * its harness's `collectToolCalls`, in the measurement container: a run whose harness has none, or
 * whose tool calls can't be read, is skipped. A metric needs a `score` of its own.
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
/**
 * How many tool calls the agent made of each of `tools`, as its harness's `collectToolCalls` read
 * them: `{ [tool]: count }`. Each is a kind, e.g. `shell`, or a harness's own tool name, e.g.
 * `Read`, and counts the calls with that kind or that name. `skipped`, saying why, when the tool
 * calls can't be read.
 */
export const toolCalled: Instrument<{ tools: string[] }, Record<string, number>> = {
  version: 1,
  async evaluate({ tools }, ctx) {
    const read = await ctx.toolCalls();
    if (read.outcome !== "collected") return { outcome: "skipped", reason: `no tool calls to read: ${read.reason}` };
    return { outcome: "measured", data: Object.fromEntries(tools.map((tool) => [tool, read.calls.filter((call) => call.kind === tool || call.tool === tool).length])) };
  },
  checkConfig(config) {
    const { tools } = (config ?? {}) as { tools?: unknown };
    const ok = Array.isArray(tools) && tools.length > 0 && tools.every((tool) => typeof tool === "string" && tool !== "");
    return ok ? [] : [["config.tools", `must be a list of tool kinds or names, at least one, got ${show(tools)}`]];
  },
};
