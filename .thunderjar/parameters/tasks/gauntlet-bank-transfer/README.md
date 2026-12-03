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
- Each obvious fix has a flaw of its own. Hidden checks score one flaw each.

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

The fix is to stop two transfers that share an account from overlapping. The store can't do that, so `transfer` needs locks of its own. The fix is below, then the flawed solutions on the way to it.

## The fix

One lock per account. A transfer takes the locks of its accounts, each once, in sorted order, and releases them in a `finally`.

```ts
// One queue per account. `lock(account)` waits its turn, then resolves to a function that frees the account.
const tails = new Map<string, Promise<void>>();

function lock(account: string): Promise<() => void> {
  const before = tails.get(account) ?? Promise.resolve();
  let release!: () => void;
  tails.set(account, before.then(() => new Promise<void>((done) => (release = done))));
  return before.then(() => release);
}

export async function transfer(store: Store, from: string, to: string, amount: number): Promise<void> {
  const releases: (() => void)[] = [];
  for (const account of [...new Set([from, to])].sort()) releases.push(await lock(account));
  try {
    const fromBalance = await store.get(from);
    if (fromBalance < amount) throw new Error("insufficient funds");
    if (from === to) return;
    const toBalance = await store.get(to);
    await store.set(from, fromBalance - amount);
    await store.set(to, toBalance + amount);
  } finally {
    for (const release of releases) release();
  }
}
```

Each part is there for a reason, and leaving any one out gives a flawed solution below.

| Part | Why |
|---|---|
| A lock at all | Two transfers on one account take turns, so neither reads a stale balance |
| `.sort()` | Everyone takes `a` before `b`, so no two transfers each hold the lock the other wants |
| `new Set` | A transfer from `a` to `a` takes `a`'s lock once, not twice |
| `finally` | A rejected transfer frees its accounts too |
| Per account, not one for everything | `a`→`b` doesn't wait for `c`→`d` |

This is `correct.ts` in `measurements/tests/fixtures/`, with the lock written out. It passes all five checks.

## Flawed solutions

Each is a step someone takes on the way to the fix. Each passes the challenge's own tests, and fails a hidden check.

```mermaid
flowchart TD
    A[Starting code: no lock] -->|lost update| B[1. Locks in argument order]
    B -->|a→b and b→a deadlock| C[2. Locks in sorted order]
    C -->|a→a locks itself out| D[Each account locked once]
    D -->|3. a rejection keeps its locks| E[Release in a finally]
    A -->|or| F[4. One global lock]
    F -->|unrelated transfers queue| E
    E --> G[The fix]
```

### 1. Locks in argument order

Fails `opposingTransfersFinish` and `selfTransferSafe`.

```ts
const releaseFrom = await lock(from);
const releaseTo = await lock(to);
```

- **The `await` between the two lines is a gap.**
  - It hands control away, even when the lock is free. In that gap another transfer takes its own first lock.
- `a`→`b` and `b`→`a`, started together:

  | Step | `a`→`b` | `b`→`a` | Holds `a` | Holds `b` |
  |---|---|---|---|---|
  | 1 | takes `a`'s lock | | `a`→`b` | |
  | 2 | | takes `b`'s lock | `a`→`b` | `b`→`a` |
  | 3 | waits for `b`'s lock | | `a`→`b` | `b`→`a` |
  | 4 | | waits for `a`'s lock | `a`→`b` | `b`→`a` |

- Each holds the lock the other is waiting for. Neither makes a single store call.
- **Also correct:** asking for both locks in one step, with no `await` between the requests. A transfer then joins both queues at once.
  ```ts
  const [releaseFrom, releaseTo] = await Promise.all([lock(from), lock(to)]);
  ```

### 2. Locks in sorted order, one per argument

Fails `selfTransferSafe`.

```ts
const [first, second] = [from, to].sort();
const releaseFirst = await lock(first);
const releaseSecond = await lock(second);
```

- Fixes the deadlock above.
- `a`→`a` takes `a`'s lock, then waits for `a`'s lock, which it holds.
- Skipping the locks for a self-transfer isn't enough either: the starting code turns 100 into 110 on `a`→`a`, with nothing else running.

### 3. No `finally`

Fails `rejectionReleases`.

```ts
for (const account of [...new Set([from, to])].sort()) releases.push(await lock(account));
// … the four store calls, which throw on insufficient funds …
for (const release of releases) release();
```

- "Insufficient funds" throws before the release line runs.
- Every later transfer on either account waits forever.

### 4. One global lock

Fails `unrelatedDontWait`.

```ts
const release = await lock("everything");
```

- Correct in every other way, and the simplest thing that works.
- `a`→`b` now waits for `c`→`d`, which the spec's third rule forbids.

### 5. Waiting on a timer

Fails every check where one transfer has to wait for another.

```ts
while (held.has(from) || held.has(to)) await sleep(1);
```

- The spec says a transfer never waits on a timer, and the checks never fire one. See "Why it can't flake".

### 6. A rejection nobody handles

Fails every check where a transfer is rejected.

```ts
const run = tail.then(() => move(store, from, to, amount));
tail = run; // the next transfer chains on a promise that may be rejected
```

- A lock built by chaining promises can leave a rejected one with no handler.
- `bun test` fails a test the moment that happens. See "Reading the results".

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
