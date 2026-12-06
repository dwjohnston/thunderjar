import { setTimeout as sleep } from "node:timers/promises";
import { type Store, move } from "./locks.ts";

const held = new Set<string>();

export async function transfer(store: Store, from: string, to: string, amount: number) {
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
