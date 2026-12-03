import { test } from "node:test";
import assert from "node:assert/strict";
import { transfer } from "../src/bank.js";
import { explore } from "../test-support/scheduler.js";

test("a transfer moves money", async () => {
  await explore({
    initial: { a: 100, b: 0 },
    tasks: [(store) => transfer(store, "a", "b", 30)],
    check: (balances) => assert.deepEqual(balances, { a: 70, b: 30 }),
  });
});

test("a transfer is rejected when funds are short", async () => {
  await explore({
    initial: { a: 10, b: 0 },
    tasks: [(store) => transfer(store, "a", "b", 30)],
    check: (balances, errors) => {
      assert.deepEqual(balances, { a: 10, b: 0 });
      assert.deepEqual(errors, ["insufficient funds"]);
    },
  });
});

test("two transfers at once both count", async () => {
  await explore({
    initial: { a: 100, b: 0 },
    tasks: [(store) => transfer(store, "a", "b", 10), (store) => transfer(store, "a", "b", 20)],
    check: (balances) => assert.deepEqual(balances, { a: 70, b: 30 }),
  });
});
