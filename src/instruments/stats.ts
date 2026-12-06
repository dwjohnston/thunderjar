// The statistics a metric can have. Apart from instruments.ts so the viewer's app can import it
// without every instrument.
import type { Stat } from "../domain/declarations.ts";
import type { ScoreKind } from "./instrument.ts";

/** Every statistic a metric can have, by the kind of score it combines: StatFor, at runtime. */
export const STATS: Record<Stat, ScoreKind> = {
  rate: "boolean",
  count: "boolean",
  mean: "number",
  median: "number",
  min: "number",
  max: "number",
  sum: "number",
};

export const isStat = (stat: unknown): stat is Stat => typeof stat === "string" && Object.hasOwn(STATS, stat);
