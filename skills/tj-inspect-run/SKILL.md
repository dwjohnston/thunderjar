---
name: tj-inspect-run
description: Inspect what a Thunderjar container run left behind, i.e. its commits and uncommitted files, with `thunderjar checkout <run>`. Use when the user wants to see a run's diff or end state, e.g. "what did run 3 change?", "check out that run", "compare the diffs of these runs".
---

<!--
🤖
This file was created with AI

Harness: Claude Code
Model: claude-opus-5-5
Supervising engineer: David Johnston

Humans: add your notes here
-->

# Inspect a container run

`thunderjar checkout <run>` makes a local branch, `thunderjar/run/<test case>/<execution>/<run>`, with the agent's commits plus one commit of anything it left uncommitted. `--shell` opens a shell in the run's postrun image instead.

## Find the run ID

A run ID is `<execution>-h<permutation hash>-i<iteration>`, e.g. `01K4X9J2E8MQZ3V7R5T0WABCDE-h4f9a21c8-i00`.

```sh
thunderjar executions                 # find the execution
thunderjar show <execution>           # its permutations and runs
thunderjar show <execution> 1-1       # one run: parameters, measures, scores
```

## Check out from a separate worktree

`checkout` doesn't only create the branch: it switches the current worktree onto it.

✅ **Do this**

```sh
git worktree add --detach ../<name>-runs
cd ../<name>-runs && bun install --frozen-lockfile
thunderjar checkout <run>
```

❌ **Don't do that**

```sh
for run in $RUNS; do thunderjar checkout "$run"; done   # in your working worktree
```

**Why:** your worktree is left on an old run's branch, without your own commits, and the next command fails. Branches are shared across worktrees, so you can still diff or push them from yours. If you did check out in place, `git switch -` takes you back.
