<!--
🤖 This file was created with AI (Claude Code, claude-opus-5-5, session_01LCLeLiDEM5mQ2hbv6fEsGg).
Humans: add your notes here
-->

# Ambient non-determinism check

Fails `bun run lint` when code outside the injected services reaches the outside world directly.

- **The rule:** all non-deterministic functionality is injected, except the logger. See "Dependency injection" in [HUMANS.md](../../HUMANS.md).
- **Run it:** `bun scripts/ambient/check.ts`, or `bun run lint`.

## What's banned

The rules are data, in [rules.ts](rules.ts). Comments are ignored.

| Kind | e.g. |
| --- | --- |
| clock | `Date.now()`, `new Date()`, `performance.now()` |
| timers | bare `setTimeout(`, `Bun.sleep(` (not `clock.setTimeout(`) |
| random | `Math.random()`, `crypto.randomUUID()`, bare `ulid()` |
| env | `process.env`, `Bun.env`, `process.cwd()`, `process.argv` |
| filesystem | `Bun.file(`, `Bun.write(`, `new Glob(`, imports from `node:fs` |
| shell | `` $`...` `` in a file that imports `$` from "bun" |
| process | `Bun.spawn(`, imports from `node:child_process` |
| network / db | `fetch(`, `new SQL(`, `new Database(`, `Bun.serve(` |
| stdio / signals | `process.stdout`, `process.exit(`, `process.on(`, `console.*(` |

## Synchronous IO

Banned in all of `src/`, the services included: `scanSync`, `spawnSync`, `readFileSync`, `require(...)` and the like.

- The one exception is `bun:sqlite`, which has no asynchronous API. Only the SQLite run data store uses it.

## What's checked

- `src/**/*.ts` and `*.tsx`.
- Not checked:
  - `src/gauntlet/`: not Thunderjar code.
  - The exempt: `src/services/`, `src/log/`, and `src/main.ts` (the composition root).
  - Test code: `*.test.*`, `*.stories.tsx`, `*.humans.*`, `*.comprehensive.*`, `src/testing/`, `fixtures/` and `test/` folders, `*TestSupport.ts`.

## The allowlist only shrinks

[allowlist.json](allowlist.json) lists the files that violated when the check was added. They may keep violating.

- A new file that violates fails the check.
- A listed file that no longer violates, or no longer exists, fails the check too. Remove it from the list.
- The list must stay sorted.

e.g. a new `Date.now()` in `src/greet.ts`:

```text
$ bun scripts/ambient/check.ts
Ambient non-determinism outside src/services. Inject the service from src/services instead (e.g. Clock, Random, Fs), and take it as a dependency:
  src/greet.ts:12  clock  const sentAt = Date.now();
```

## Shrinking the allowlist

1. Pick a file from `allowlist.json`.
2. Replace each flagged call with a service from `src/services`, e.g. `deps.clock.now()` for `Date.now()`.
3. Run `bun scripts/ambient/check.ts`. It tells you to remove the file from the list.
4. Remove it.
