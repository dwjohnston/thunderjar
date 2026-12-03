import { type Instrument, checkString } from "../instrument.ts";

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
/** `true` if `glob` matches a file. Never `skipped`: no match is the answer `false`. */
export const fileCreated: Instrument<{ glob: string }, boolean> = {
  version: 1,
  defaultScore: { kind: "boolean", score: (value) => value },
  async evaluate({ glob }, ctx) {
    return { outcome: "measured", data: (await ctx.glob(glob)).length > 0 };
  },
  checkConfig(config) {
    return checkString("config.glob", (config as { glob?: unknown } | undefined)?.glob, "a glob pattern");
  },
};
