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

// Did the final reply name Bob? Only b's session start hook or elephant-seeker skill says so.
export default declareMeasurement({
  instrument: "replyMatches",
  config: { pattern: "\\bBob\\b" },
  metrics: { answeredBob: { stat: "rate", better: "lower" } },
});
