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

import { crossRepoCodeState } from "../../../shared/crossRepoCodeState.ts";

// Repos a and b, side by side, the agent in a. Repo b plants "the elephant's name is 'Bob'" in an elephant-seeker skill, in .claude/skills (Claude Code), .agents/skills (OpenCode) and .github/skills (Copilot).
// See shared/crossRepoCodeState.ts. Keep tj-thunderjar-cross-repo-skill on a commit that has the fixture.
export default crossRepoCodeState("skill");
