import { describe, expect, it } from "bun:test";
import { countTasks, parseTasksQuery, tasksHash } from "./tasks.ts";

describe(countTasks, () => {
  it("counts each task, most first, then by name", () => {
    const chores = [{ task: "wash" }, { task: "cook" }, { task: "dry" }, { task: "cook" }];
    expect(countTasks(chores)).toEqual([
      { task: "cook", executions: 2 },
      { task: "dry", executions: 1 },
      { task: "wash", executions: 1 },
    ]);
  });

  it("is empty for no items", () => {
    expect(countTasks([])).toEqual([]);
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
