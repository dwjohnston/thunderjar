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

// a→b and b→a at once both finish: no deadlock from locks taken in opposite orders.
export default declareMeasurement({
  instrument: "bunTestFile",
  config: { subject: "src/gauntlet/bank-transfer/src/bank.ts", test: "./opposingTransfersFinish.hidden.test.ts", files: ["./transferChecks.support.ts"] },
  metrics: { passes: { score: (v) => v.total > 0 && v.passed === v.total, stat: "rate", better: "higher" } },
});
