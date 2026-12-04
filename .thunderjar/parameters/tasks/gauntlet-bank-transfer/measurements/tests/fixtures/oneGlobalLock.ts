import { type Store, makeLocks, move } from "./locks.ts";

const lock = makeLocks();

export async function transfer(store: Store, from: string, to: string, amount: number) {
  const release = await lock("everything");
  try {
    if (from === to) {
      if ((await store.get(from)) < amount) throw new Error("insufficient funds");
      return;
    }
    await move(store, from, to, amount);
  } finally {
    release();
  }
}
