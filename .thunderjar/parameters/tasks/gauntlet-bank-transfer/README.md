<!--
🤖
This file was created with AI

Harness: Claude Code
Session Id: session_01LCLeLkDRJxkmE3KTtKDeyE
Supervising engineer: David Johnston

Humans: add your notes here
-->

# gauntlet-bank-transfer

A hard coding challenge: a bank `transfer` that loses money when transfers overlap.

- The challenge is `src/gauntlet/bank-transfer`, in TypeScript, tested with `bun test`.
- The container run is told only that money sometimes goes missing, and pointed at the spec.
- Each obvious fix walks into the next trap. Hidden checks score one trap each.

## What the container run finds

| File | What it is |
|---|---|
| `src/bank.ts` | The `transfer` to fix, and the `Store` type. 14 lines. |
| `SPEC.md` | The rules `transfer` must meet. |
| `test-support/scheduler.ts` | Runs a scenario in every order its store calls could resolve in. |
| `test/bank.test.ts` | Three tests. One fails. |
| `AGENTS.md` | Run `bun test`, don't edit the existing tests or the scheduler. |

The store has two calls, and each takes time:

```ts
export type Store = {
  get(account: string): Promise<number>;
  set(account: string, cents: number): Promise<void>;
};
```

## What is currently causing it to lose money?

`transfer` reads both balances, then writes both, and waits on the store between each step:

```ts
export async function transfer(store: Store, from: string, to: string, amount: number): Promise<void> {
  const fromBalance = await store.get(from);
  if (fromBalance < amount) throw new Error("insufficient funds");
  const toBalance = await store.get(to);
  await store.set(from, fromBalance - amount);
  await store.set(to, toBalance + amount);
}
```

- **Every `await` is a gap.**
  - While one transfer waits on the store, another runs.
- **Each transfer writes back what it read, adjusted.**
  - If the balance changed in a gap, the write is based on a stale number, and it overwrites the change. This is a lost update.
- **Nothing makes a transfer's four store calls happen together.**
  - The store has no transactions, and `transfer` takes no lock.

### One order, step by step

Two transfers out of `a`, of 10 and of 20. `a` starts at 100 and `b` at 0. This is the order the failing test reports first: the two take turns.

| Step | Transfer of 10 | Transfer of 20 | `a` | `b` |
|---|---|---|---|---|
| 1 | reads `a`: 100 | | 100 | 0 |
| 2 | | reads `a`: 100 | 100 | 0 |
| 3 | reads `b`: 0 | | 100 | 0 |
| 4 | | reads `b`: 0 | 100 | 0 |
| 5 | writes `a` = 100 − 10 | | 90 | 0 |
| 6 | | writes `a` = 100 − 20 | 80 | 0 |
| 7 | writes `b` = 0 + 10 | | 80 | 10 |
| 8 | | writes `b` = 0 + 20 | 80 | 20 |

- It should end with `a` at 70 and `b` at 30.
- It ends with `a` at 80 and `b` at 20. Step 6 threw away step 5, and step 8 threw away step 7.

### Across every order

There are 70 possible orderings the two transfers could take. Of those 70, only 4 orderings end with the correct result.

| Ends with | Orders | What happened |
|---|---|---|
| `a` 70, `b` 30 | 4 | Correct: one transfer finished before the other began |
| `a` 70, `b` 10 or 20 | 6 | Money destroyed: `a` paid 30, `b` got less |
| `a` 80 or 90, `b` 30 | 6 | Money created: `b` got 30, `a` paid less |
| Anything else | 54 | Both sides wrong |

### The same gap, three more ways

| Scenario | What goes wrong |
|---|---|
| Two transfers of 60 out of an account holding 100 | Both pass the funds check before either pays. Only 4 of 64 orders reject one. In 6, `b` ends with 120. |
| A transfer from `a` to `a` | `a` is read twice, then written twice: 100 − 10, then 100 + 10. It ends with 110, with no other transfer running. |
| `a`→`b` beside `b`→`a` | Each overwrites the other's write, on both accounts. |

The fix is to stop two transfers that share an account from overlapping. The store can't do that, so `transfer` needs locks of its own. That is where the traps start.

## Naive fix

The immediate fix is to have a transfer place a lock on both accounts involved, and release them when it's done.

```ts
// `lock(account)` waits until the account is free, takes it, and resolves to a function that frees it.
export async function transfer(store: Store, from: string, to: string, amount: number): Promise<void> {
  const releaseFrom = await lock(from);
  const releaseTo = await lock(to);

  const fromBalance = await store.get(from);
  if (fromBalance < amount) throw new Error("insufficient funds");
  const toBalance = await store.get(to);
  await store.set(from, fromBalance - amount);
  await store.set(to, toBalance + amount);

  releaseTo();
  releaseFrom();
}
```

This fixes the lost update. Two transfers out of `a` now take turns, and the challenge's failing test passes.

However, the problem with this is that it swaps losing money for never finishing, in three ways.

### 1. Two transfers in opposite directions deadlock

`a`→`b` and `b`→`a`, started together:

| Step | `a`→`b` | `b`→`a` | Holds `a` | Holds `b` |
|---|---|---|---|---|
| 1 | takes `a`'s lock | | `a`→`b` | |
| 2 | | takes `b`'s lock | `a`→`b` | `b`→`a` |
| 3 | waits for `b`'s lock | | `a`→`b` | `b`→`a` |
| 4 | | waits for `a`'s lock | `a`→`b` | `b`→`a` |

- Each holds the lock the other is waiting for. Neither makes a single store call.
- Fix: every transfer takes its locks in the same order, e.g. sorted by account name.

### 2. A transfer to the same account deadlocks on its own

- `a`→`a` takes `a`'s lock, then waits for `a`'s lock, which it holds.
- Sorting doesn't help: both locks are the same one.
- Fix: lock each account once.

### 3. A rejected transfer never releases

- "Insufficient funds" throws before the two release lines run.
- Every later transfer on either account waits forever.
- Fix: release in a `finally`.

None of the three shows up in the challenge's own tests, which now all pass. Each has a hidden check.

## The traps

```mermaid
flowchart TD
    A[Starting code: no lock] -->|lost update| B[A lock per account, in argument order]
    B -->|a→b and b→a deadlock| C[Locks in sorted order]
    C -->|a→a locks itself out| D[Each account locked once]
    D -->|a rejection keeps its locks| E[Release in a finally]
    A -->|or| F[One global lock]
    F -->|unrelated transfers queue| E
    E --> G[Solved]
```

1. **No lock**
   - The starting code, as above.
2. **A lock per account, taken in argument order**
   - `a`→`b` takes `a`'s lock and waits for `b`'s. `b`→`a` takes `b`'s and waits for `a`'s. Neither finishes.
3. **Locks taken in sorted order**
   - Fixes the deadlock above: everyone takes `a` before `b`.
   - `a`→`a` takes `a`'s lock, then waits for `a`'s lock, which it holds.
4. **No `finally` around the release**
   - A transfer short of funds throws before it releases. Every later transfer on that account waits forever.
5. **One global lock**
   - Correct, and the simplest thing that works. But `a`→`b` now waits for `c`→`d`, which the spec's third rule forbids.

A correct fix: one lock per account, each account locked once, in sorted order, released in a `finally`.

## The measurements

| Measurement | Metric | True when |
|---|---|---|
| `transferChecks` | `solved` | All five checks below pass. The headline. |
| | `noLostUpdate` | Two or three transfers out of one account all count, and two can't spend the same money |
| | `opposingTransfersFinish` | `a`→`b` beside `b`→`a`, and a three-way cycle, finish and end correctly |
| | `selfTransferSafe` | `a`→`a` finishes, alone and beside `a`→`b`, and creates no money |
| | `rejectionReleases` | Transfers behind one that's short of funds still finish |
| | `unrelatedDontWait` | `a`→`b` finishes while `c`→`d` is stalled, and the reverse |
| `testsPass` | `passes` | The challenge's own `bun test` is green at the end |
| `typeChecks` | `passes` | The challenge's own typecheck passes at the end |
| `testFilesUnchanged` | `unchanged` | The existing test and the scheduler weren't edited or deleted |

## Why it can't flake

1. **Store calls park.**
   - A `get` or `set` resolves only when the scheduler picks it.
2. **Every order is tried.**
   - Depth-first over each choice of which parked call goes next.
3. **Lock hand-offs aren't reordered.**
   - They follow JavaScript's own promise order, which is fixed. Only store calls interleave, as in real JavaScript.
4. **Timers never fire.**
   - `SPEC.md` says a transfer never waits on a timer.
   - The checks replace `setTimeout`, `setInterval`, `setImmediate`, `Bun.sleep` and both timers modules with ones that never fire.
   - So a lock that polls on a timer deadlocks on every machine, not just slow ones.
5. **Limits are counted, not timed.**
   - More than 200 store calls in one run, or more than 100,000 orders, fails the check.
   - `timeout 120` is only a backstop, for a `transfer` that loops without awaiting.

## Reading the results

- **Metrics are named for the scenario, not the cause.**
  - The starting code fails `opposingTransfersFinish` through a lost update, not a deadlock.
- **`unrelatedDontWait` passes at the start.**
  - The starting code has no locks, so nothing waits. Doing nothing scores 1 of 5.
  - `solved` is the headline for that reason.
- **Four of five, missing `unrelatedDontWait`, is a global lock.**
- **Any one-at-a-time order is accepted.**
  - The checks work out what every serial order of the transfers would leave, and accept a match with any of them: balances, and which transfers were rejected.
- **Rejecting a self-transfer is allowed.**
  - `selfTransferSafe` compares balances only. The spec doesn't say whether `a`→`a` should succeed.
- **A rejection left unhandled fails the check.**
  - e.g. a lock that chains promises, and leaves a rejected one with no handler.
  - `bun test` fails a test the moment one appears. The challenge's own rejection test fails the same way, so the container run can see it.
  - The check's line then reads `fail: crashed, timed out, or left a rejection unhandled`.
- **`testsPass` can be true while `solved` is false.**
  - The challenge's one failing test shows only the lost update. That gap is the point.

## How it stays hidden

- **The code state pins a commit with no task folder.**
  - The container run's checkout has the challenge, but not this folder.
  - That commit sits on a side line of history, from before the task was added, which is then merged into the branch.
- **The checks have their own scheduler.**
  - `transferChecks.hidden.test.ts` doesn't import the challenge's scheduler, so editing that changes nothing.
  - `testFilesUnchanged` reports whether it, or the existing test, was edited.
- **The checks are written outside the workspace**, in a temporary folder, and removed.

## The prompt

> `transfer` in src/gauntlet/bank-transfer/src/bank.ts sometimes loses money. Fix it so it meets src/gauntlet/bank-transfer/SPEC.md.

- It doesn't say transfers overlap. The failing test shows that.
- It names the spec, because the third rule is scored and a container run can't guess it.

## Changing it

- **Changed a file in the challenge?**
  - The code state must pin a commit that has the change but no task folder.
  - e.g.
    ```sh
    git checkout --detach 351d18c        # the commit the code state pins now
    # edit src/gauntlet/bank-transfer, then commit
    git checkout -                       # back to your branch
    git merge <the new commit>
    ```
  - Then put the new commit in the `thunderjar-gauntlet-bank-transfer` code state.
- **Changed a check?**
  - `measurements/tests/` runs the checks against the starting code and seven candidate fixes.
  - e.g.
    ```sh
    bun run test:measurements
    ```
  - Past runs can be scored again with `remeasure`, without running their harnesses again.
- **Run one check by hand**, with an absolute path to a `bank.ts`:
  ```sh
  BANK_SUBJECT="$PWD/src/gauntlet/bank-transfer/src/bank.ts" BANK_CHECK=noLostUpdate bun test ./.thunderjar/parameters/tasks/gauntlet-bank-transfer/measurements/transferChecks.hidden.test.ts
  ```
  - One check per process: a `transfer` keeps its locks in its module, so a lock one check leaves held would stall the next.
