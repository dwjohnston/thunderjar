/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Session Id: d78642e2-c858-51db-bb5e-8914c72c1bfe
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

import { declareInitialPrompt, writePrompt } from "thunderjar";

// The user's prompt, word for word. From the fixture's root, @a.ts is a/a.ts.
export default declareInitialPrompt({
  applyParameter: () => writePrompt("tell what @a.ts does"),
  timeoutSeconds: 300,
});
