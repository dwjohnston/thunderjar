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

---

## Reply: is the AI's solution just escaping the scheduler?

No, it's the other way round. The AI's solution is correct. The hidden checks set it up so it can't work.

### Both solutions lock per account, not per store

- **Reference** (`tests/fixtures/correct.ts`): one lock per account, in a single module-level table. It takes them in sorted account order, so there's no deadlock. If a lock is taken, it awaits until it's released, as you say.
- **The AI's**: also one lock per account. It takes both accounts at once or neither, which avoids deadlock a different way. The difference is where the table lives: one per store, `WeakMap<Store, Locks>`. The spec allows that: "Every transfer on a store runs in this one process."

On one shared store, the two behave the same.

### What the hidden checks do

`run()` in `transferChecks.support.ts` gives each transfer a new `store` object, though all of them write the same `balances`:

```ts
transfers.forEach(([from, to, amount], task) => {
  const store: Store = { get: …, set: … };   // a new object per transfer
  transfer(store, from, to, amount);
});
```

So with `a→b 10` and `a→b 20`:

| | Reference | AI's |
|---|---|---|
| Lock table transfer 1 uses | the module's table | the table for store #1 |
| Lock table transfer 2 uses | the module's table | the table for store #2 |
| Does transfer 2 wait on `a`? | yes | no, its table shows `a` as free |
| Result | `a: 70` ✅ | `a: 80`, an update lost ❌ |

In a real program, two transfers on one bank would share one store object, and the AI's locks would work. The hidden checks pretend there are two stores in front of one set of balances, a case the spec never describes.

The challenge's own `test-support/scheduler.ts` gets this right: every task gets the same store.

### So

- The checks only pass solutions whose lock table is global to the module.
- Keying it per store is a design choice the checks punish, not a bug.
- The fix is in the checks: one shared store per `run()`.

---

## Reply: where are "the hidden checks"?

In the task's measurements folder, `.thunderjar/parameters/tasks/gauntlet-bank-transfer/measurements/`:

- **`transferChecks.support.ts`** holds all five checks and their scheduler. The bug is in its `run()` function, which builds a new `store` for each transfer inside `transfers.forEach(...)`.
- **`<check>.hidden.test.ts`**, e.g. `noLostUpdate.hidden.test.ts`, are one-line test files. Each runs one check.
- **`<check>.ts`**, e.g. `noLostUpdate.ts`, are the measurements. Each runs its `.hidden.test.ts` against the container run's `bank.ts`, using the `bunTestFile` instrument.

They're called hidden because they live in the task, which the container run never sees: its code state pins a commit from before the task existed.

The challenge's own tests, which the container run can see, are in `src/gauntlet/bank-transfer/test/`, and those share one store correctly.

---

## Reply: links

- [measurements/](../../.thunderjar/parameters/tasks/gauntlet-bank-transfer/measurements/): the task's measurements folder
  - [transferChecks.support.ts](../../.thunderjar/parameters/tasks/gauntlet-bank-transfer/measurements/transferChecks.support.ts): the five checks and their scheduler. The bug is in `run()`.
  - [noLostUpdate.hidden.test.ts](../../.thunderjar/parameters/tasks/gauntlet-bank-transfer/measurements/noLostUpdate.hidden.test.ts): one check's test file
  - [noLostUpdate.ts](../../.thunderjar/parameters/tasks/gauntlet-bank-transfer/measurements/noLostUpdate.ts): that check's measurement
  - [tests/fixtures/correct.ts](../../.thunderjar/parameters/tasks/gauntlet-bank-transfer/measurements/tests/fixtures/correct.ts): the reference solution, with its lock table in the module
- [src/gauntlet/bank-transfer/test/](../../src/gauntlet/bank-transfer/test/): the challenge's own tests, which the container run sees
  - [test-support/scheduler.ts](../../src/gauntlet/bank-transfer/test-support/scheduler.ts): their scheduler, which shares one store
- [SPEC.md](../../src/gauntlet/bank-transfer/SPEC.md)
