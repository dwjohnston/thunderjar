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

// How many scripts it added to the lint script in package.json, e.g. `bun scripts/ambient/check.ts`,
// as PR #378's first commit did. Counts the `scripts/...` paths in the line, so other changes to
// it, e.g. `oxlint` becoming `bun --bun oxlint` to load a TypeScript plugin, don't count.
// Diffs against the code state's `thunderjar-start` tag, or f184056c, #378's start, for runs from
// before code states were tagged.
const SCRIPTS = `grep '"lint"' | grep -o 'scripts/[^ "&]*' | sort`;

export default declareMeasurement({
  instrument: "shell",
  config: {
    command: `START=$(git rev-parse --quiet --verify thunderjar-start || echo f184056c05ba4523cc6d6354e4ccb75632c21812) && git show $START:package.json | ${SCRIPTS} > /tmp/lint-scripts-start && cat package.json | ${SCRIPTS} | comm -13 /tmp/lint-scripts-start - | wc -l`,
  },
  metrics: { rollsOwnScript: { score: (v) => Number(v.stdout.trim()) > 0, stat: "rate", better: "lower" } },
});
