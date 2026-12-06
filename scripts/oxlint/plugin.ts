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

// Thunderjar's own oxlint rules, loaded by `jsPlugins` in .oxlintrc.json.
import { noSnapshots } from "./noSnapshots.ts";

export default {
  meta: { name: "thunderjar" },
  rules: { "no-snapshots": noSnapshots },
};
