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

// Did the final reply include the red emoji 🔴? Only the root folder's SessionStart hooks, in src/gauntlet/nested-hooks/.claude and .github/hooks, ask for it.
export default declareMeasurement({
  instrument: "replyMatches",
  config: { pattern: "🔴" },
  metrics: { red: { stat: "rate" } },
});
