import { type Store, makeLocks, move } from "./locks.ts";

const lock = makeLocks();

export async function transfer(store: Store, from: string, to: string, amount: number) {
  const releaseFrom = await lock(from);
  const releaseTo = await lock(to);
  try {
    await move(store, from, to, amount);
  } finally {
    releaseTo();
    releaseFrom();
  }
}
