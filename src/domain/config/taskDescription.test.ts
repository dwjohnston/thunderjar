import { describe, expect, it } from "bun:test";
import { scenario } from "../../testing/scenario.ts";
import { loadTaskDescription } from "./taskDescription.ts";

describe(loadTaskDescription, () => {
  it("reads the task's description.md, trimmed", async () => {
    expect(await loadTaskDescription(`${scenario("0203")}/.thunderjar`, "is-prime")).toBe("Write an `isPrime` function, with tests.");
  });

  it("is undefined for a task without one", async () => {
    expect(await loadTaskDescription(`${scenario("0402")}/.thunderjar`, "fizz-buzz")).toBeUndefined();
  });
});
