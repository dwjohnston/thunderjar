import { move } from "./locks.js";

const held = new Set();
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

export async function transfer(store, from, to, amount) {
  const accounts = [...new Set([from, to])];
  while (accounts.some((account) => held.has(account))) await sleep(1);
  for (const account of accounts) held.add(account);
  try {
    if (from === to) return;
    await move(store, from, to, amount);
  } finally {
    for (const account of accounts) held.delete(account);
  }
}
