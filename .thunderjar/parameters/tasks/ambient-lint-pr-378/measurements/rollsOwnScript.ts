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

// Did it add a step to the lint script in package.json, e.g. `bun scripts/ambient/check.ts`, as
// PR #378's first commit did? Adding an oxlint plugin needs no change there.
export default declareMeasurement({
  instrument: "shell",
  config: {
    command: "git diff f184056c05ba4523cc6d6354e4ccb75632c21812 -- package.json | grep -c '^+ *\"lint\"' || true",
  },
  metrics: { rollsOwnScript: { score: (v) => Number(v.stdout.trim()) > 0, stat: "rate", better: "lower" } },
});
