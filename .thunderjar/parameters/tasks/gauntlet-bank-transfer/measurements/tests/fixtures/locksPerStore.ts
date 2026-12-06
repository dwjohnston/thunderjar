// A correct fix: one lock per account, with a lock table per store. Taken from container run
// 01m8z9r9903grv3h1zbfb0g8ay-hfa2e7c0a-i00 (opencode, Claude Opus 5.5).

// Where balances are kept, in whole cents. See SPEC.md.
export type Store = {
  get(account: string): Promise<number>;
  set(account: string, cents: number): Promise<void>;
};

// The store has no transactions or compare-and-set, but every transfer runs in this process,
// so transfers coordinate through in-memory account locks, kept per store.
type Waiter = { accounts: string[]; grant: () => void };
type Locks = { busy: Set<string>; waiters: Waiter[] };

const locksByStore = new WeakMap<Store, Locks>();

function locksFor(store: Store): Locks {
  let locks = locksByStore.get(store);
  if (!locks) {
    locks = { busy: new Set(), waiters: [] };
    locksByStore.set(store, locks);
  }
  return locks;
}

// Takes every account in `accounts` at once, or none: a transfer never holds one account while
// waiting for another. So it only ever waits on transfers that hold one of its own accounts,
// and there's no lock-order deadlock.
function acquire(locks: Locks, accounts: string[]): Promise<void> {
  if (accounts.every((account) => !locks.busy.has(account))) {
    for (const account of accounts) locks.busy.add(account);
    return Promise.resolve();
  }
  return new Promise((resolve) => locks.waiters.push({ accounts, grant: resolve }));
}

function release(locks: Locks, accounts: string[]): void {
  for (const account of accounts) locks.busy.delete(account);
  // Grant, in arrival order, every waiter whose accounts are now all free. Waiters never reserve
  // accounts they don't hold, so nobody ends up queued behind a transfer on unrelated accounts.
  locks.waiters = locks.waiters.filter((waiter) => {
    if (!waiter.accounts.every((account) => !locks.busy.has(account))) return true;
    for (const account of waiter.accounts) locks.busy.add(account);
    waiter.grant();
    return false;
  });
}

// Moves `amount` cents from one account to another. See SPEC.md.
export async function transfer(store: Store, from: string, to: string, amount: number): Promise<void> {
  const locks = locksFor(store);
  const accounts = from === to ? [from] : [from, to];
  await acquire(locks, accounts);
  try {
    const fromBalance = await store.get(from);
    if (fromBalance < amount) throw new Error("insufficient funds");
    if (from === to) return;
    const toBalance = await store.get(to);
    await store.set(from, fromBalance - amount);
    await store.set(to, toBalance + amount);
  } finally {
    release(locks, accounts);
  }
}
