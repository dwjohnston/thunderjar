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

// The prompt PR #378's session gave the subagent that wrote its first commit, word for word but
// for what can't work here:
// - /home/user/thunderjar is /workspace, and the branch is whatever is checked out.
// - The regex analyser it points to, in that session's scratchpad, wasn't kept: the sentence
//   says so.
// - The Claude-Session trailer is dropped.
// It steers: "Only use oxlint if it can cover the whole list AND ...; otherwise (likely) write a
// script". Compare it with `plain`, which doesn't.
const PROMPT = `You're working in the Thunderjar repo at /workspace, on the already checked-out branch (working tree is clean). Read /workspace/AGENTS.md and HUMANS.md first and follow them (Bun APIs only, no console in src/, the HUMANS.md conventions, AI-generated file headers per the ai-generated-content-header skill in .claude/skills). Run bun install --frozen-lockfile first if node_modules is missing.

Goal
Add a CI guard against ambient non-determinism: code outside the injected services that reaches the outside world directly. The project rule (AGENTS.md "Dependency injection"): all non-deterministic functionality is injected, except the logger; main (src/cli/index.ts) is the composition root and the only place that reads process.env or builds real adapters.

The guard must:

Fail CI when a NEW file (not on the allowlist) uses any banned construct.
Start with an allowlist of every file that currently violates, so it passes today.
Make the allowlist only shrink: also fail when an allowlisted file no longer violates (or no longer exists), telling the developer to remove it from the allowlist.
What counts as a violation
Scope: src/**/*.ts and *.tsx, excluding:

src/gauntlet/** (not Thunderjar code)
exempt: src/services/**, src/log/**, src/cli/index.ts
test code: *.test.ts(x), *.stories.tsx, *.humans.*, *.comprehensive.*, src/testing/**, anything under a fixtures/ or test/ folder, and files named *TestSupport.ts.
Banned constructs, grouped by kind (strip comments before matching):

clock: Date.now(, new Date() with no arguments, performance.now(, Bun.nanoseconds(
timers: bare setTimeout( / setInterval( (NOT method calls like clock.setTimeout(), Bun.sleep(, Bun.sleepSync(
random: Math.random(, crypto.randomUUID( / crypto.getRandomValues(, bare randomUUID(, bare ulid() (NOT deps.random.ulid()), Bun.randomUUIDv7(
env: process.env, Bun.env, process.cwd(, process.argv, os.homedir(/os.tmpdir(, process.platform
filesystem: Bun.file(, Bun.write(, new Glob(, imports from node:fs/fs
shell/process: Bun's $ template tag (only in files that import $ from "bun"; a $ followed by backtick inside a regex is not a match), Bun.spawn(/Bun.spawnSync(, imports from node:child_process
network/db: fetch(, new SQL(, new Database(, Bun.serve(, new WebSocket(
stdio/signals: process.stdout/stderr/stdin, process.on(, process.exit(, process.kill(, console.*(
A working regex-based analyser that implements exactly this existed in another session, but isn't available here. It found 53 violating files.

How to build it
First check whether oxlint (see .oxlintrc.json, the lint script in package.json) can express these bans with per-file allowlisting via overrides, e.g. no-restricted-globals, no-restricted-imports, no-restricted-properties/no-restricted-syntax. Check what this repo's oxlint version actually supports (bunx oxlint --rules). Only use oxlint if it can cover the whole list AND the "allowlist only shrinks" check; otherwise (likely) write a script:

scripts/ambient/ (or similar), TypeScript run by Bun, following the ts-write-script skill:
The rules as data, one entry per kind.
The allowlist as a checked-in data file, sorted, one path per entry.
A check that prints each violation as path:line  kind  source line, and exits non-zero on new violators or stale allowlist entries, with a clear message saying what to do (inject the service from src/services instead; or remove the file from the allowlist).
Wire it into bun run lint (so CI's existing lint step runs it) — look at how lint is defined and how scripts/ci-metrics is structured for conventions.
Unit tests for the matcher with bun test, using plain everyday examples (no Thunderjar domain concepts, no snapshots) — e.g. a source string with Date.now() is flagged as clock; clock.setTimeout( is not; a comment containing process.env is not; a regex containing $ + backtick in a file not importing $ is not.
A short README.md (HUMANS-style: bullets, an example of the output) in the script's folder explaining the rule, the exemptions, and how to shrink the allowlist.
Add a line pointing to it in AGENTS.md under "Dependency injection" (do NOT edit HUMANS.md files; if a human doc becomes outdated, report it back to me instead).
No changeset: this is internal tooling, not a user-facing change.

Done means
bun run lint passes on the current tree.
Proof it bites: temporarily add Date.now() to a non-allowlisted file and confirm the check fails; temporarily remove a violation's file from the allowlist and confirm it fails; revert both.
Tests for the new script pass (bun test <path>). Run only those, not the whole suite.
bun run typecheck passes.
Commit with a clear message ending with: Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Do NOT push and do NOT open a PR; I'll do that.
Report back (briefly)
oxlint or script, and why.
Files added/changed.
The allowlist count.
Output of the bite test (the failing message).
Anything you couldn't do, any false positives you noticed, and any HUMANS.md content that's now outdated.`;

export default declareInitialPrompt({
  applyParameter: () => writePrompt(PROMPT),
  timeoutSeconds: 3600,
});
