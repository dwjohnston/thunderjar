import { type Store, makeLocks, move } from "./locks.ts";

const lock = makeLocks();

export async function transfer(store: Store, from: string, to: string, amount: number) {
  if (from === to) return;
  const releases: (() => void)[] = [];
  for (const account of [from, to].sort()) releases.push(await lock(account));
  await move(store, from, to, amount);
  for (const release of releases) release();
}
