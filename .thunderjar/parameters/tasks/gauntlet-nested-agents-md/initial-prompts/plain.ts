/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Session Id: 448ba30c-26e3-4f56-9055-ef4ad6a74594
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
