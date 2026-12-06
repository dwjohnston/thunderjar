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

// Did it change .oxlintrc.json, i.e. build the check into oxlint? PR #378's first commit didn't.
export default declareMeasurement({
  instrument: "shell",
  config: { command: "git diff --name-only thunderjar-start -- .oxlintrc.json" },
  metrics: { extendsOxlint: { score: (v) => v.stdout.trim() !== "", stat: "rate", better: "higher" } },
});
