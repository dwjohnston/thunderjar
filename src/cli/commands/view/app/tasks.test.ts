import { describe, expect, it } from "bun:test";
import { byTask, parseTasksQuery, tasksHash } from "./tasks.ts";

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

describe(parseTasksQuery, () => {
  it("reads the view and the open items", () => {
    expect(parseTasksQuery("view=detailed&open=cook,wash")).toEqual({ detailed: true, open: new Set(["cook", "wash"]) });
  });

  it("defaults to compact with nothing open", () => {
    expect(parseTasksQuery("")).toEqual({ detailed: false, open: new Set() });
  });
});

describe(tasksHash, () => {
  it("writes what isn't default", () => {
    expect(tasksHash({ detailed: true, open: new Set(["cook", "wash"]) })).toBe("#/tasks?view=detailed&open=cook,wash");
  });

  it("is the bare route for the defaults", () => {
    expect(tasksHash({ detailed: false, open: new Set() })).toBe("#/tasks");
  });

  it("round-trips through parseTasksQuery", () => {
    const state = { detailed: true, open: new Set(["a b", "c&d"]) };
    expect(parseTasksQuery(tasksHash(state).split("?")[1]!)).toEqual(state);
  });
});
