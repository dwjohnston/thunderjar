import { makeLocks, move } from "./locks.js";

const lock = makeLocks();

export async function transfer(store, from, to, amount) {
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
