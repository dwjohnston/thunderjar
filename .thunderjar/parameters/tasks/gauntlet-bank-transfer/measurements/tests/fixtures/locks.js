// A lock per key, handed over first come, first served. `lock(key)` resolves to its release.
export function makeLocks() {
  const tails = new Map();
  return (key) => {
    const before = tails.get(key) ?? Promise.resolve();
    let release;
    tails.set(key, before.then(() => new Promise((done) => (release = done))));
    return before.then(() => release);
  };
}

// The challenge's starting transfer, with no locking.
export async function move(store, from, to, amount) {
  const fromBalance = await store.get(from);
  if (fromBalance < amount) throw new Error("insufficient funds");
  const toBalance = await store.get(to);
  await store.set(from, fromBalance - amount);
  await store.set(to, toBalance + amount);
}
