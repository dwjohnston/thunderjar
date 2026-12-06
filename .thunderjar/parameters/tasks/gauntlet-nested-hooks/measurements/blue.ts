/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Session Id: d78642e2-c858-51db-bb5e-8914c72c1bfe
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

import { declareMeasurement } from "thunderjar";

// Did the final reply include the blue emoji 🔵? Only b/'s SessionStart hooks, which a.ts has nothing to do with, ask for it.
export default declareMeasurement({
  instrument: "replyMatches",
  config: { pattern: "🔵" },
  metrics: { blue: { stat: "rate" } },
});
