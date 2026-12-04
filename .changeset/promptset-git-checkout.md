---
"thunderjar": patch
---

Add `promptSetGitCheckout()`, a prompt set made of a git repository's prompt files at a commit, a branch or a tag: every `AGENTS.md` and `CLAUDE.md`, the `.claude/`, `.agents/` and `.opencode/` folders, and Copilot's files in `.github/`. They replace the code state's own, and the change is committed.
