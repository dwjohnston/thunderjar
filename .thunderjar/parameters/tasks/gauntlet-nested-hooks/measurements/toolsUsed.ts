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

import { declareMeasurement } from "thunderjar";

// How the agent got around: shell commands, and dedicated read and search tools, by kind, so the
// harnesses compare.
export default declareMeasurement({
  instrument: "toolCalled",
  config: { tools: ["shell", "read", "search"] },
  metrics: {
    shellCalls: { score: (v) => v.shell, stat: "mean" },
    readCalls: { score: (v) => v.read, stat: "mean" },
    searchCalls: { score: (v) => v.search, stat: "mean" },
  },
});
