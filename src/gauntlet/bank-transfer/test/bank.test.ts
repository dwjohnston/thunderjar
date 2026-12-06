import { expect, test } from "bun:test";
import { transfer } from "../src/bank.ts";
import { explore } from "../test-support/scheduler.ts";

test("a transfer moves money", async () => {
  await explore({
    initial: { a: 100, b: 0 },
    tasks: [(store) => transfer(store, "a", "b", 30)],
    check: (balances) => expect(balances).toEqual({ a: 70, b: 30 }),
  });
});

test("a transfer is rejected when funds are short", async () => {
  await explore({
    initial: { a: 10, b: 0 },
    tasks: [(store) => transfer(store, "a", "b", 30)],
    check: (balances, errors) => {
      expect(balances).toEqual({ a: 10, b: 0 });
      expect(errors).toEqual(["insufficient funds"]);
    },
  });
});

test("two transfers at once both count", async () => {
  await explore({
    initial: { a: 100, b: 0 },
    tasks: [(store) => transfer(store, "a", "b", 10), (store) => transfer(store, "a", "b", 20)],
    check: (balances) => expect(balances).toEqual({ a: 70, b: 30 }),
  });
});
