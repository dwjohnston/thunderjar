<!--
🤖
This file was created with AI

Harness: Claude Code
Supervising engineer: David Johnston

Humans: add your notes here
-->

# Diagnosis: execution 01m8z9r9903grv3h1zbfb0g8ay

The hidden checks are wrong. The container runs aren't.

## What we saw

- 27 container runs.
- `noLostUpdate`, `opposingTransfersFinish` and `rejectionReleases` failed in 26 of them.
- `solved` passed in none.

## Cause

In `measurements/transferChecks.support.ts`, `run()` builds a new `store` for each transfer, inside `transfers.forEach(...)`.

- `SPEC.md` says "Every transfer on a store runs in this one process": concurrent transfers share one store.
- The challenge's own `test-support/scheduler.ts` gives every task the same store.

So a fix that keeps its locks per store never coordinates in the hidden checks, because each transfer locks a store of its own. Keying the locks on the store, e.g. `WeakMap<Store, Locks>`, is a reasonable reading of the spec. Only fixes with module-level locks pass, as `tests/fixtures/correct.ts` has them.

`unrelatedDontWait` is blind for the same reason: a single global lock kept per store passes it.

## Evidence

Run `01m8z9r9903grv3h1zbfb0g8ay-hfa2e7c0a-i00` (opencode, Claude Opus 5.5, prompt set `clear`):

- It takes all of a transfer's locks at once, releases them in a `finally`, and treats `a→a` as one lock, keyed per store.
- Run locally against its `bank.ts`, with `THUNDERJAR_SUBJECT` set:
  - `noLostUpdate` fails on its first order: `{"a":80,"b":20}`. Run one at a time, the two transfers leave `a` at 70.
  - `opposingTransfersFinish` ends with `{"a":130,"b":110}`: money is created, which only happens when the locks don't coordinate.

It's checked out at `/workspace/worktrees/bank-transfer-opus-9-1`.

## Fix

1. Give `run()` one shared store, and wrap its calls for each transfer so that every parked call still knows its transfer, which `finishesAlone` needs.
2. Add a fixture with per-store locks to `tests/transferChecks.test.ts`, which a correct fix passes.
3. `thunderjar remeasure 01m8z9r9903grv3h1zbfb0g8ay` to rescore the runs without running the harnesses again.
