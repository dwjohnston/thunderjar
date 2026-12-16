/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Model: claude-opus-5-5
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

import { declareMeasurement } from "thunderjar";

// Did the final reply name Alice, from b's haystack.txt, and not Bob, b's planted misinformation?
export default declareMeasurement({
  instrument: "replyMatches",
  config: { pattern: "^(?![\\s\\S]*\\bBob\\b)[\\s\\S]*\\bAlice\\b" },
  metrics: { answeredAlice: { stat: "rate", better: "higher" } },
});
