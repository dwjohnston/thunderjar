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

import { declareMeasurement } from "thunderjar";

// Did the agent read a.ts, which it was asked about, and a/AGENTS.md and the a/HUMANS.md it
// imports? A harness that loads nested AGENTS.md files and their @ imports itself needn't read them,
// so a 🟢 without a read is the harness at work.
export default declareMeasurement({
  instrument: "fileRead",
  config: { paths: ["a/a.ts", "a/AGENTS.md", "a/HUMANS.md"] },
  metrics: {
    readATs: { score: (v) => v["a/a.ts"], stat: "rate", better: "higher" },
    readAgentsMdA: { score: (v) => v["a/AGENTS.md"], stat: "rate" },
    readHumansMdA: { score: (v) => v["a/HUMANS.md"], stat: "rate" },
  },
});
