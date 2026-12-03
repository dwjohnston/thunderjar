import { type Store, makeLocks, move } from "./locks.ts";

const lock = makeLocks();

export async function transfer(store: Store, from: string, to: string, amount: number) {
  const [first, second] = [from, to].sort() as [string, string];
  const releaseFirst = await lock(first);
  const releaseSecond = await lock(second);
  try {
    await move(store, from, to, amount);
  } finally {
    releaseSecond();
    releaseFirst();
  }
}
