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

import { declareTestCase } from "thunderjar";
import { gauntletHarnessModels } from "../shared/gauntletHarnessModels.ts";

// Gauntlet: src/gauntlet/bank-transfer, a transfer that loses money when transfers overlap. The
// first fix that comes to mind deadlocks, and so does the second. Hidden checks try every order.
// The container run works in this repository, with its everyday AGENTS.md and skills, and no prompt set.
// One iteration of each pair; `run gauntlet-bank-transfer --iterations 5` for five.
export default declareTestCase({
  baseImage: ["node20"],
  codeState: ["thunderjar-gauntlet-bank-transfer"],
  promptSet: ["none"],
  harnessModel: [...gauntletHarnessModels],
  task: "gauntlet-bank-transfer",
  initialPrompt: ["plain"],
  iterations: 1,
});
