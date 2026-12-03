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

import { declareInitialPrompt, writePrompt } from "thunderjar";

// Says money goes missing, not that transfers overlap. Names the spec, as its rules are what the
// hidden checks score. Paths are from the repository root, where the container run starts.
export default declareInitialPrompt({
  applyParameter: () =>
    writePrompt("`transfer` in src/gauntlet/bank-transfer/src/bank.js sometimes loses money. Fix it so it meets src/gauntlet/bank-transfer/SPEC.md."),
  timeoutSeconds: 900,
});
