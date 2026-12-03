import { makeLocks, move } from "./locks.js";

const lock = makeLocks();

export async function transfer(store, from, to, amount) {
  const releaseFrom = await lock(from);
  const releaseTo = await lock(to);
  try {
    await move(store, from, to, amount);
  } finally {
    releaseTo();
    releaseFrom();
  }
}
