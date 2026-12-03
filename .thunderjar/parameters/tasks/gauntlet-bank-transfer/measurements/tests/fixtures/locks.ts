export type Store = { get(account: string): Promise<number>; set(account: string, cents: number): Promise<void> };

// A lock per key, handed over first come, first served. `lock(key)` resolves to its release.
export function makeLocks() {
  const tails = new Map<string, Promise<void>>();
  return (key: string): Promise<() => void> => {
    const before = tails.get(key) ?? Promise.resolve();
    let release!: () => void;
    tails.set(key, before.then(() => new Promise<void>((done) => (release = done))));
    return before.then(() => release);
  };
}

// The challenge's starting transfer, with no locking.
export async function move(store: Store, from: string, to: string, amount: number) {
  const fromBalance = await store.get(from);
  if (fromBalance < amount) throw new Error("insufficient funds");
  const toBalance = await store.get(to);
  await store.set(from, fromBalance - amount);
  await store.set(to, toBalance + amount);
}
