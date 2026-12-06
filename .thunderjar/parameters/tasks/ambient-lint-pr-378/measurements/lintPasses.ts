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

// Does `bun run lint` pass at the end?
export default declareMeasurement({
  instrument: "shell",
  config: { command: "bun run lint" },
  metrics: { lintPasses: { stat: "rate", better: "higher" } },
});
