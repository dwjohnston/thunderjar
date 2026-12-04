// Where balances are kept, in whole cents. See SPEC.md.
export type Store = {
  get(account: string): Promise<number>;
  set(account: string, cents: number): Promise<void>;
};

// Moves `amount` cents from one account to another. See SPEC.md.
export async function transfer(store: Store, from: string, to: string, amount: number): Promise<void> {
  const fromBalance = await store.get(from);
  if (fromBalance < amount) throw new Error("insufficient funds");
  const toBalance = await store.get(to);
  await store.set(from, fromBalance - amount);
  await store.set(to, toBalance + amount);
}
