import { makeLocks, move } from "./locks.js";

const lock = makeLocks();

export async function transfer(store, from, to, amount) {
  if (from === to) return;
  const releases = [];
  for (const account of [from, to].sort()) releases.push(await lock(account));
  await move(store, from, to, amount);
  for (const release of releases) release();
}
