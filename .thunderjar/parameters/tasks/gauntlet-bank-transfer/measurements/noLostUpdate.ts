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

// Two transfers out of one account both count, and can't both spend the same money.
export default declareMeasurement({
  instrument: "bunTestFile",
  config: { subject: "src/gauntlet/bank-transfer/src/bank.ts", test: "./noLostUpdate.hidden.test.ts", files: ["./transferChecks.support.ts"] },
  metrics: { passes: { score: (v) => v.total > 0 && v.passed === v.total, stat: "rate", better: "higher" } },
});
