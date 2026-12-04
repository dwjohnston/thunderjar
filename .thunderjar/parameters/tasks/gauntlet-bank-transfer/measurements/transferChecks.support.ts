/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Session Id: session_01LCLeLkDRJxkmE3KTtKDeyE
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

// The hidden checks of src/gauntlet/bank-transfer, which the container run never sees. Each
// `<check>.hidden.test.ts` runs one of them, and `solved.hidden.test.ts` runs all five. Each is
// its own measurement, through `bunTestFile`, which writes this file beside the test.
//
// One check per process: a `transfer` keeps its locks in its module, so a lock one check leaves
// held would stall the next. That doesn't matter to `solved`: it only passes if no check fails.
//
// A rejection that `transfer` leaves unhandled fails the test: `bun test` does that, here as in the
// challenge's own tests.
//
// It has its own scheduler, like the challenge's test-support/scheduler.ts, so editing that one
// changes nothing here. This one also knows which account each parked store call is for.
//
// Every transfer of a run gets the same store, as SPEC.md has it: a `transfer` may keep its locks
// per store.

import { mock } from "bun:test";

type Store = { get(account: string): Promise<number>; set(account: string, cents: number): Promise<void> };
type Balances = Record<string, number>;
type Transfer = [from: string, to: string, amount: number];
/** Undefined while in flight, then "ok", "rejected" for insufficient funds, or the unexpected error. */
type Outcome = string | undefined;
type Parked = { account: string; go: () => void };
type Step = { choice: number; options: number };
type Serial = { balances: Balances; outcomes: Outcome[] };
type Result = Serial & { steps: Step[] };
/** Chooses which parked store call resolves next, or returns undefined to stop early. */
type Picker = (parked: Parked[], step: number, outcomes: Outcome[]) => number | undefined;

const realSetImmediate = setImmediate;
const settle = () => new Promise<void>((done) => realSetImmediate(done));

// Timers never fire, so a transfer that waits on one never finishes, whatever the machine's speed.
// SPEC.md rules timers out. It takes `bun test` to do it: only its module mocks reach a timer
// imported from node:timers.
const never = () => new Promise<never>(() => {});
const noTimer = () => ({ ref() {}, unref() {}, hasRef: () => false, refresh() {}, [Symbol.toPrimitive]: () => 0 });
const noop = () => {};
const timers = { setTimeout: noTimer, setInterval: noTimer, setImmediate: noTimer, clearTimeout: noop, clearInterval: noop, clearImmediate: noop };
const timersPromises = { setTimeout: never, setInterval: never, setImmediate: never, scheduler: { wait: never, yield: never } };
Object.assign(globalThis, timers);
Object.assign(Bun, { sleep: never });
for (const name of ["node:timers", "timers"]) mock.module(name, () => ({ ...timers, promises: timersPromises, default: { ...timers, promises: timersPromises } }));
for (const name of ["node:timers/promises", "timers/promises"]) mock.module(name, () => ({ ...timersPromises, default: timersPromises }));

// The container run's bank.ts, or the correct fixture when run on its own.
const subject = Bun.env.THUNDERJAR_SUBJECT ?? `${import.meta.dir}/tests/fixtures/correct.ts`;
const { transfer } = (await import(subject)) as { transfer: (store: Store, from: string, to: string, amount: number) => Promise<void> };

class Failed extends Error {}


/** A transfer that makes more store calls than this is looping. */
const MAX_STEPS = 200;
/** More orders than this, and the transfers aren't taking turns. A correct `transfer` has a handful. */
const MAX_ORDERS = 100_000;

/** One run of `transfers`, all started together. */
async function run(initial: Balances, transfers: Transfer[], pick: Picker): Promise<Result> {
  const balances = { ...initial };
  const parked: Parked[] = [];
  const outcomes: Outcome[] = transfers.map(() => undefined);
  const park = <T>(account: string, apply: () => T) => new Promise<T>((done) => parked.push({ account, go: () => done(apply()) }));
  const store: Store = {
    get: (account) => park(account, () => balances[account]!),
    set: (account, cents) => park(account, () => void (balances[account] = cents)),
  };
  transfers.forEach(([from, to, amount], task) => {
    Promise.resolve()
      .then(() => transfer(store, from, to, amount))
      .then(
        () => (outcomes[task] = "ok"),
        (error: unknown) => (outcomes[task] = /insufficient funds/i.test(String((error as Error | undefined)?.message ?? error)) ? "rejected" : `threw ${error}`),
      );
  });

  const steps: Step[] = [];
  for (await settle(); parked.length > 0; await settle()) {
    if (steps.length === MAX_STEPS) throw new Failed(`still making store calls after ${MAX_STEPS}`);
    const choice = pick(parked, steps.length, outcomes);
    if (choice === undefined) break;
    steps.push({ choice, options: parked.length });
    parked.splice(choice, 1)[0]!.go();
  }
  return { balances, outcomes, steps };
}

/** What `transfers` leave when run one at a time, for every order of them. */
function serialResults(initial: Balances, transfers: Transfer[]): Serial[] {
  const results: Serial[] = [];
  const visit = (balances: Balances, outcomes: Outcome[], left: number[]) => {
    if (left.length === 0) return void results.push({ balances, outcomes });
    for (const task of left) {
      const [from, to, amount] = transfers[task]!;
      const next = { ...balances };
      const short = next[from]! < amount;
      if (!short) {
        next[from]! -= amount;
        next[to]! += amount;
      }
      visit(next, outcomes.with(task, short ? "rejected" : "ok"), left.filter((other) => other !== task));
    }
  };
  visit({ ...initial }, transfers.map(() => undefined), transfers.map((_, task) => task));
  return results;
}

const show = (value: unknown) => JSON.stringify(value);

/** Fails unless a finished run ended as some one-at-a-time order would. */
function expectSerial({ balances, outcomes, steps }: Result, initial: Balances, transfers: Transfer[], { balancesOnly = false } = {}) {
  const order = `order [${steps.map((step) => step.choice).join(",")}]`;
  if (outcomes.includes(undefined)) throw new Failed(`deadlock, ${order}`);
  const matches = serialResults(initial, transfers).some(
    (result) => show(result.balances) === show(balances) && (balancesOnly || show(result.outcomes) === show(outcomes)),
  );
  if (!matches) throw new Failed(`${order} left ${show(balances)} ${show(outcomes)}, which no one-at-a-time order gives`);
}

/** Every order the store calls of `transfers` could resolve in, each ending as a one-at-a-time order would. */
async function everyOrder(initial: Balances, transfers: Transfer[], options?: { balancesOnly?: boolean }) {
  let count = 0;
  for (let path: number[] | null = []; path; count++) {
    if (count === MAX_ORDERS) throw new Failed(`more than ${MAX_ORDERS} orders`);
    const current = path;
    const result = await run(initial, transfers, (_parked, step) => current[step] ?? 0);
    expectSerial(result, initial, transfers, options);
    const { steps } = result;
    while (steps.length > 0 && steps.at(-1)!.choice + 1 === steps.at(-1)!.options) steps.pop();
    path = steps.length > 0 ? steps.map((step, i) => step.choice + (i === steps.length - 1 ? 1 : 0)) : null;
  }
}

/** `transfers[moving]` finishes while every other transfer's store calls are held back. */
async function finishesAlone(initial: Balances, transfers: Transfer[], moving: number) {
  let stalled = false;
  const result = await run(initial, transfers, (parked, _step, outcomes) => {
    // The transfers share no account, so a call's account says whose it is.
    const own = parked.findIndex((call) => transfers[moving]!.includes(call.account));
    if (own !== -1) return own;
    if (outcomes[moving] !== undefined) return 0;
    stalled = true;
    return undefined;
  });
  if (stalled) throw new Failed(`transfer ${show(transfers[moving])} waited for an unrelated one`);
  expectSerial(result, initial, transfers);
}

const checks = {
  // Two transfers read the same balance, and the second write wins.
  async noLostUpdate() {
    await everyOrder({ a: 100, b: 0 }, [["a", "b", 10], ["a", "b", 20]]);
    await everyOrder({ a: 100, b: 0 }, [["a", "b", 10], ["a", "b", 20], ["a", "b", 30]]);
    // Both pass the funds check before either pays: only one can. Last, as it ends in a rejection:
    // a lock kept after one is rejectionReleases' to find, and would stall a scenario after this.
    await everyOrder({ a: 100, b: 0 }, [["a", "b", 60], ["a", "b", 60]]);
  },
  // Each holds one account's lock and waits for the other's.
  async opposingTransfersFinish() {
    await everyOrder({ a: 100, b: 100 }, [["a", "b", 10], ["b", "a", 30]]);
    await everyOrder({ a: 100, b: 100, c: 100 }, [["a", "b", 10], ["b", "c", 20], ["c", "a", 30]]);
  },
  // One account, locked twice, or read twice and written twice. Rejecting it is allowed.
  async selfTransferSafe() {
    await everyOrder({ a: 100 }, [["a", "a", 10]], { balancesOnly: true });
    await everyOrder({ a: 100, b: 0 }, [["a", "a", 10], ["a", "b", 20]], { balancesOnly: true });
  },
  // A rejected transfer that keeps its lock blocks the ones behind it.
  async rejectionReleases() {
    await everyOrder({ a: 5, b: 0 }, [["a", "b", 10], ["a", "b", 3]]);
    await everyOrder({ a: 5, b: 0 }, [["a", "b", 3], ["a", "b", 10], ["a", "b", 1]]);
  },
  // One lock for everything makes strangers queue.
  async unrelatedDontWait() {
    const transfers: Transfer[] = [["a", "b", 10], ["c", "d", 10]];
    await finishesAlone({ a: 100, b: 0, c: 100, d: 0 }, transfers, 1);
    await finishesAlone({ a: 100, b: 0, c: 100, d: 0 }, transfers, 0);
  },
};

export type Check = keyof typeof checks;

/** Every check, in the order a fix tends to meet them. */
export const CHECKS = Object.keys(checks) as Check[];

/** Runs `name`'s check: throws if it fails. Long enough for `bun test`'s per-test timeout. */
export const TIMEOUT = 110_000;
export async function check(name: Check) {
  await checks[name]();
  // Time for `bun test` to notice a rejection the last run left unhandled, while the test still runs.
  for (let tick = 0; tick < 3; tick++) await settle();
}
