# Bank spec

Balances are whole cents, held in a store.

## The store

- `await store.get(account)` reads a balance.
- `await store.set(account, cents)` writes one.

Each call takes time, and other transfers run while it is in flight. The store has nothing else: no transactions, and no compare-and-set.

Every transfer on a store runs in this one process.

## `transfer(store, from, to, amount)`

Moves `amount` from one account to another.

Rejects with `insufficient funds` when `from` holds less than `amount`. A rejected transfer changes no balance.

Many transfers can be in flight at once. Whatever order the store's calls resolve in:

1. The balances end as they would if the transfers had run one at a time, in some order.
2. Every transfer finishes.
3. A transfer never waits for a transfer it shares no account with.

A transfer waits only on the store, never on a timer.
