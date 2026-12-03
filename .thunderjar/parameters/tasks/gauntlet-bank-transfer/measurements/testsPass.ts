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

// The challenge's own tests pass at the end, with any the container run added. One of them fails at the start.
export default declareMeasurement({
  instrument: "shell",
  config: { command: "cd src/gauntlet/bank-transfer && timeout 120 node --test" },
  metrics: { passes: { stat: "rate", better: "higher" } },
});
