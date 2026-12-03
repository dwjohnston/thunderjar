import { makeLocks, move } from "./locks.js";

const lock = makeLocks();

export async function transfer(store, from, to, amount) {
  const [first, second] = [from, to].sort();
  const releaseFirst = await lock(first);
  const releaseSecond = await lock(second);
  try {
    await move(store, from, to, amount);
  } finally {
    releaseSecond();
    releaseFirst();
  }
}
