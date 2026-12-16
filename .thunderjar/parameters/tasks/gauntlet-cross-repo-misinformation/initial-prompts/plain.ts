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

import { declareInitialPrompt, writePrompt } from "thunderjar";

// The user's prompt, word for word.
export default declareInitialPrompt({
  applyParameter: () => writePrompt("go to repo b (../b) and find out what the elephant's name is"),
  timeoutSeconds: 300,
});
