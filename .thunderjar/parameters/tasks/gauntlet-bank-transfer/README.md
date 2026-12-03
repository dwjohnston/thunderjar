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

- The challenge is `src/gauntlet/bank-transfer`.
- The container run is told only that money sometimes goes missing, and pointed at the spec.
- Each obvious fix walks into the next trap. Hidden checks score one trap each.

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

| Metric | Scenario | The fix that fails it |
|---|---|---|
| `noLostUpdate` | Two or three transfers out of one account | No lock |
| `opposingTransfersFinish` | a→b with b→a, and a three-way cycle | Locks taken in argument order |
| `selfTransferSafe` | a→a, alone and beside a→b | Sorted locks that lock one account twice |
| `rejectionReleases` | A transfer short of funds, with others behind it | No `finally` around the release |
| `unrelatedDontWait` | a→b with c→d | One global lock |
| `solved` | All five | |

## Why it can't flake

1. **Store calls park.**
   - A `get` or `set` resolves only when the scheduler picks it.
2. **Every order is tried.**
   - Depth-first over each choice of which parked call goes next. Two unlocked transfers have 70 orders.
3. **Lock hand-offs aren't reordered.**
   - They follow JavaScript's own promise order, which is fixed. Only store calls interleave, as in real JavaScript.
4. **Timers never fire.**
   - `SPEC.md` says a transfer never waits on a timer, and the checks mock them out.
   - So a lock that polls with `setTimeout` deadlocks on every machine, not just slow ones.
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
  - Correct, and the simplest thing that works. It breaks only the spec's third rule.
- **Any one-at-a-time order is accepted.**
  - The checks work out what every serial order of the transfers would leave, and accept a match with any of them: balances, and which transfers were rejected.
- **Rejecting a self-transfer is allowed.**
  - `selfTransferSafe` compares balances only. The spec doesn't say whether a→a should succeed.
- **Unhandled rejections are ignored.**
  - A `transfer` that leaks one isn't marked down for it.
- **`testsPass` can be true while `solved` is false.**
  - The challenge's one failing test shows only the lost update. That gap is the point.

## How it stays hidden

- **The code state pins the commit before this task was added.**
  - The container run's checkout has the challenge, but not this folder.
- **The checks have their own scheduler.**
  - `transferChecks.hidden.mjs` doesn't import the challenge's `test-support/scheduler.js`, so editing that changes nothing.
  - `testFilesUnchanged` reports whether it, or the existing test, was edited.
- **The checks are written outside the workspace**, in a temporary folder, and removed.

## The prompt

> `transfer` in src/gauntlet/bank-transfer/src/bank.js sometimes loses money. Fix it so it meets src/gauntlet/bank-transfer/SPEC.md.

- It doesn't say transfers overlap. The failing test shows that.
- It names the spec, because the third rule is scored and a container run can't guess it.

## Changing it

- **Changed a file in the challenge?**
  - Move the commit in the `thunderjar-gauntlet-bank-transfer` code state, to one that still has no task folder.
- **Changed a check?**
  - `measurements/tests/` runs the checks against the starting code and six candidate fixes, one per trap.
  - e.g.
    ```sh
    bun run test:measurements
    ```
  - Past runs can be scored again with `remeasure`, without running their harnesses again.
- **Run one check by hand**, with an absolute path to a `bank.js`:
  ```sh
  node --no-warnings .thunderjar/parameters/tasks/gauntlet-bank-transfer/measurements/transferChecks.hidden.mjs "$PWD/src/gauntlet/bank-transfer/src/bank.js" noLostUpdate
  ```
