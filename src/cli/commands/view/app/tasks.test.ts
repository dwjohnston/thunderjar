import { describe, expect, it } from "bun:test";
import { byTask } from "./tasks.ts";

describe(byTask, () => {
  it("groups by task, most first, then by name, keeping each group's order", () => {
    const items = [
      { task: "wash", day: 1 },
      { task: "cook", day: 2 },
      { task: "dry", day: 3 },
      { task: "cook", day: 4 },
    ];
    expect(byTask(items)).toEqual([
      { task: "cook", items: [{ task: "cook", day: 2 }, { task: "cook", day: 4 }] },
      { task: "dry", items: [{ task: "dry", day: 3 }] },
      { task: "wash", items: [{ task: "wash", day: 1 }] },
    ]);
  });

  it("is empty for no items", () => {
    expect(byTask([])).toEqual([]);
  });
});
