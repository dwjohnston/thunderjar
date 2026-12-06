// The statistics a metric can have, and the kind of score each combines.
import type { Stat } from "./declarations.ts";

/** What a score is, at runtime. */
export type ScoreKind = "boolean" | "number";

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
