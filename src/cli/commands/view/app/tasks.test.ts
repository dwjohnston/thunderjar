import { describe, expect, it } from "bun:test";
import { taskCounts } from "./tasks.ts";

describe(taskCounts, () => {
  it("counts each task, most first, then by name", () => {
    const items = [{ task: "wash" }, { task: "cook" }, { task: "dry" }, { task: "cook" }];
    expect(taskCounts(items)).toEqual([
      { task: "cook", count: 2 },
      { task: "dry", count: 1 },
      { task: "wash", count: 1 },
    ]);
  });

  it("is empty for no items", () => {
    expect(taskCounts([])).toEqual([]);
  });
});
