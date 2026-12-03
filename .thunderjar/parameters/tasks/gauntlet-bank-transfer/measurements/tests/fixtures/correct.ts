import { type Store, makeLocks } from "./locks.ts";

const lock = makeLocks();

export async function transfer(store: Store, from: string, to: string, amount: number) {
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
