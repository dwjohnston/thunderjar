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

// Did the final reply include the red emoji 🔴? Only the root HUMANS.md, imported by the root AGENTS.md, in src/gauntlet/nested-humans-md, asks for it.
export default declareMeasurement({
  instrument: "replyMatches",
  config: { pattern: "🔴" },
  metrics: { red: { stat: "rate" } },
});
