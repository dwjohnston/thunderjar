import type { Store } from "./locks.ts";

// Correct, but every rejected transfer leaves a second rejected promise that nobody handles.
let tail: Promise<unknown> = Promise.resolve();

export async function transfer(store: Store, from: string, to: string, amount: number) {
  const run = tail.catch(() => {}).then(async () => {
    const fromBalance = await store.get(from);
    if (fromBalance < amount) throw new Error("insufficient funds");
    if (from === to) return;
    const toBalance = await store.get(to);
    await store.set(from, fromBalance - amount);
    await store.set(to, toBalance + amount);
  });
  tail = run;
  run.then(() => {});
  return run;
}
