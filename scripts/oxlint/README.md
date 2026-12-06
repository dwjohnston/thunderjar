<!--
🤖 This file was created with AI (Claude Code, claude-opus-5-5, session_01LCLeLiDEM5mQ2hbv6fEsGg).
Humans: add your notes here
-->

# Thunderjar's oxlint plugin

Thunderjar's own oxlint rules, loaded by `jsPlugins` in [.oxlintrc.json](../../.oxlintrc.json). They run in `bun run lint`.

## `thunderjar/no-ambient-nondeterminism`

Fails when code outside the injected services reaches the outside world directly.

- **The rule:** all non-deterministic functionality is injected, except the logger. See "Dependency injection" in [HUMANS.md](../../HUMANS.md).
- **Source:** [noAmbientNondeterminism.ts](noAmbientNondeterminism.ts). What's banned is data, grouped by kind, in `KINDS`.
- **Tests:** `bun test scripts/oxlint`.

### What's banned

It reads the syntax tree, so comments, strings and locals of the same name don't count.

| Kind | e.g. |
| --- | --- |
| clock | `Date.now`, `new Date()`, `performance.now` |
| timers | bare `setTimeout(`, `Bun.sleep` (not `clock.setTimeout(`) |
| random | `Math.random`, `crypto.randomUUID`, bare `ulid()` |
| env | `process.env`, `Bun.env`, `process.cwd`, `process.argv` |
| filesystem | `Bun.file`, `Bun.write`, `new Glob(`, `import { file } from "bun"`, imports from `node:fs` |
| shell | `` $`...` `` where `$` is imported from "bun" |
| process | `Bun.spawn`, imports from `node:child_process` |
| network / db | `fetch(`, `new SQL(`, `new Database(`, `Bun.serve` |
| stdio / signals | `process.stdout`, `process.exit`, `process.on`, `console.*` |

`import type` is fine.

### Where it's on

Set by `overrides` in `.oxlintrc.json`.

- On: `src/**/*.ts` and `*.tsx`.
- Off:
  - The exempt: `src/services/`, `src/log/`, and `src/cli/index.ts` (the composition root).
  - Test code: `*.test.*`, `*.stories.tsx`, `*.humans.*`, `*.comprehensive.*`, `src/testing/`, `fixtures/` and `test/` folders, `*TestSupport.ts`.
  - `src/gauntlet/`: not Thunderjar code, ignored by oxlint altogether.

e.g. a new `Date.now()` in `src/greet.ts`:

```text
$ bun run lint
src/greet.ts:12:17: error thunderjar(no-ambient-nondeterminism): Ambient non-determinism (clock): `Date.now`. Inject the service from src/services instead (e.g. Clock, Random, Fs), and take it as a dependency.
```

### The allowlist only shrinks

The files that broke the rule when it was added start with a disable comment:

```ts
/* oxlint-disable thunderjar/no-ambient-nondeterminism -- allowlisted until it takes its services: see scripts/oxlint/README.md */
```

- A new file that breaks the rule fails lint.
- `bun run lint` runs oxlint with `--report-unused-disable-directives-severity=error`, so a disable comment in a file that no longer breaks the rule fails lint too:

  ```text
  src/greet.ts:1:1: error: Unused oxlint-disable directive (no problems were reported).
  ```

- List the files still on it with `git grep -l "oxlint-disable thunderjar/no-ambient-nondeterminism" src`.

### Shrinking the allowlist

1. Pick a file with the disable comment.
2. Replace each banned call with a service from `src/services`, e.g. `deps.clock.now()` for `Date.now()`. Delete the comment to see what's left.
3. Run `bun run lint` until it passes without the comment.

## Writing a rule

- The plugin is a plain ESLint-style plugin object, exported from [plugin.ts](plugin.ts). The installed oxlint has no `definePlugin` helper.
- oxlint runs plugins under Node, so imports between plugin files need their `.ts` extension.
- oxlint's `RuleTester` (`oxlint/plugins-dev`) doesn't run under Bun, so the tests run the real oxlint over temp files.
