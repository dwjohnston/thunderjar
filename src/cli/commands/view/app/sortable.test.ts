/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

import { describe, expect, test } from "bun:test";
import { nextSort, sortRows } from "./sortable.tsx";

const fruit = [
  { name: "pear", price: 3 },
  { name: "apple", price: 1 },
  { name: "fig", price: undefined },
  { name: "banana10", price: 2 },
  { name: "banana9", price: 2 },
];
const price = (f: (typeof fruit)[number]) => f.price;
const name = (f: (typeof fruit)[number]) => f.name;

describe(sortRows, () => {
  test("ascending and descending by a number", () => {
    expect(sortRows(fruit, price, 1).map(name)).toEqual(["apple", "banana10", "banana9", "pear", "fig"]);
    expect(sortRows(fruit, price, -1).map(name)).toEqual(["pear", "banana10", "banana9", "apple", "fig"]);
  });
  test("a row with no value goes last either way", () => {
    expect(sortRows(fruit, price, 1).at(-1)!.name).toBe("fig");
    expect(sortRows(fruit, price, -1).at(-1)!.name).toBe("fig");
  });
  test("text in natural order", () => {
    expect(sortRows(fruit, name, 1).map(name)).toEqual(["apple", "banana9", "banana10", "fig", "pear"]);
  });
  test("leaves the rows it was given as they were", () => {
    sortRows(fruit, price, 1);
    expect(fruit[0]!.name).toBe("pear");
  });
});

describe(nextSort, () => {
  test("a new column starts the way it was asked to", () => {
    expect(nextSort(undefined, "price", -1)).toEqual({ key: "price", dir: -1 });
  });
  test("the same column flips", () => {
    expect(nextSort({ key: "price", dir: -1 }, "price", -1)).toEqual({ key: "price", dir: 1 });
  });
  test("another column starts afresh", () => {
    expect(nextSort({ key: "price", dir: 1 }, "name", 1)).toEqual({ key: "name", dir: 1 });
  });
});
