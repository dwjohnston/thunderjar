/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Session Id: session_01LCLeLkDRJxkmE3KTtKDeyE
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

import { declareMeasurement } from "thunderjar";

// The challenge still passes its own typecheck at the end. It does at the start.
export default declareMeasurement({
  instrument: "shell",
  config: { command: "cd src/gauntlet/bank-transfer && timeout 120 bun run typecheck" },
  metrics: { passes: { stat: "rate", better: "higher" } },
});
