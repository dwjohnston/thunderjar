/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Session Id: 448ba30c-26e3-4f56-9055-ef4ad6a74594
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

import { declareMeasurement } from "thunderjar";

// Did the final reply include the blue emoji 🔵? Only b/AGENTS.md, which a.ts has nothing to do with, asks for it.
export default declareMeasurement({
  instrument: "replyMatches",
  config: { pattern: "🔵" },
  metrics: { blue: { stat: "rate" } },
});
