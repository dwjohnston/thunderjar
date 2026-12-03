// Moves `amount` cents from one account to another. See SPEC.md.
export async function transfer(store, from, to, amount) {
  const fromBalance = await store.get(from);
  if (fromBalance < amount) throw new Error("insufficient funds");
  const toBalance = await store.get(to);
  await store.set(from, fromBalance - amount);
  await store.set(to, toBalance + amount);
}
