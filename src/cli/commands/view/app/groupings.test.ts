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
import type { Axis } from "../../../../config/permutations.ts";
import {
  addMerge,
  axisSortKey,
  axisTicks,
  byDifference,
  compareHash,
  compareSortValues,
  filterRuns,
  filtersFromItems,
  formatItem,
  groupingsOf,
  groupingValue,
  letter,
  measurementRow,
  mergesAfterFilter,
  mergesAsItems,
  mergesFromItems,
  mergesOfQuery,
  parseCompareQuery,
  parseItem,
  parseTaskQuery,
  parseTaskFilters,
  parseTaskSort,
  percentOn,
  varyingTitle,
  extraModelId,
  setFilter,
  pillText,
  resolveComparison,
  splitAxes,
  stackRows,
  taskHash,
  variantsOf,
  withViewSettings,
} from "./groupings.ts";
import type { TaskMetric, TaskRun } from "./taskRuns.ts";

const hash = (c: string) => c.repeat(64);

let n = 0;
/** A run of `bun`, `start`, `promptSet`, `claude/opus` and `go`, each with hash `a…`, unless `parameters` says otherwise. */
function run(parameters: Partial<Record<Axis, [string, string]>> = {}, values: Record<string, number> = {}, modelId = "opus-1"): TaskRun {
  const p = (axis: Axis, name: string) => {
    const [n, h] = parameters[axis] ?? [name, "a"];
    return { name: n, hash: hash(h) };
  };
  n++;
  return {
    containerRunId: `01EXEC-h${"0".repeat(8)}-i${String(n).padStart(2, "0")}`,
    executionId: "01EXEC",
    name: `1-${n}`,
    parameters: { baseImage: p("baseImage", "bun"), codeState: p("codeState", "start"), promptSet: p("promptSet", "none"), harnessModel: p("harnessModel", "claude/opus"), initialPrompt: p("initialPrompt", "go") },
    modelId,
    ranAt: "2026-12-01T00:00:00.000Z",
    durationMs: 1000,
    end: "done",
    clean: true,
    values,
  };
}

describe("items", () => {
  test("a name is encoded, so its @ and / don't split it", () => {
    const item = { name: "claude@1.0/opus", hash: hash("b"), modelId: "opus-1,2" };

    expect(formatItem(item)).toBe("claude%401.0%2Fopus@bbbbbbbb/opus-1%2C2");
    expect(parseItem(formatItem(item))).toEqual({ name: "claude@1.0/opus", hash: "bbbbbbbb", modelId: "opus-1,2" });
  });

  test("text that isn't an item is undefined", () => {
    expect(parseItem("no-hash")).toBeUndefined();
    expect(parseItem("name@not-hex")).toBeUndefined();
  });
});

describe(groupingsOf, () => {
  test("runs with equal parameters share a grouping, whatever execution they came from", () => {
    const runs = [run(), { ...run(), executionId: "01OTHER" }, run({ promptSet: ["skill", "b"] })];

    const groupings = groupingsOf(runs, []);

    expect(groupings.map((g) => g.runs.length)).toEqual([2, 1]);
  });

  test("a different hash of the same name is a different grouping, until they're treated as the same", () => {
    const runs = [run(), run({ promptSet: ["none", "b"] })];
    const keys = variantsOf(runs, "promptSet").map((v) => v.key);

    expect(groupingsOf(runs, []).length).toBe(2);
    const [merged] = groupingsOf(runs, [{ axis: "promptSet", keys }]);
    expect(merged!.runs.length).toBe(2);
    expect(pillText(merged!.variants.promptSet)).toMatchObject({ name: "none", tab: "2 hashes", merged: true });
  });

  test("harnessModel's variant includes its model ID", () => {
    const runs = [run({}, {}, "opus-1"), run({}, {}, "opus-2")];

    expect(groupingsOf(runs, []).length).toBe(2);
  });

  test("only the axes that differ vary", () => {
    const groupings = groupingsOf([run(), run({ codeState: ["later", "c"] })], []);

    expect(splitAxes(groupings)).toEqual({ varying: ["codeState"], same: ["baseImage", "promptSet", "harnessModel", "initialPrompt"] });
  });
});

describe(addMerge, () => {
  test("a merge that shares a variant folds into the one before", () => {
    const merges = addMerge(addMerge([], "promptSet", ["a", "b"]), "promptSet", ["b", "c"]);

    expect(merges).toEqual([{ axis: "promptSet", keys: ["a", "b", "c"] }]);
  });

  test("fewer than two variants change nothing", () => {
    expect(addMerge([], "promptSet", ["a"])).toEqual([]);
  });
});

describe("links", () => {
  test("Compare sends the same axes as keys, and each grouping's differing axes", () => {
    const runs = [run(), run({ promptSet: ["skill", "b"] })];

    const link = compareHash("is prime", groupingsOf(runs, []));

    expect(link).toBe(
      "#/task/is%20prime/compare?baseImage=bun@aaaaaaaa&codeState=start@aaaaaaaa&harnessModel=claude%2Fopus@aaaaaaaa/opus-1&initialPrompt=go@aaaaaaaa&g=promptSet:none@aaaaaaaa&g=promptSet:skill@bbbbbbbb",
    );
  });

  test("a comparison's link gives back its groupings, with the shared axes in each", () => {
    const runs = [run(), run({ promptSet: ["skill", "b"] })];
    const query = parseCompareQuery(compareHash("t", groupingsOf(runs, []), { measurements: ["a.b"], view: "table" }).split("?")[1]!);

    expect(query.groupings.length).toBe(2);
    expect(query.groupings[1]).toMatchObject({ baseImage: [{ name: "bun", hash: "aaaaaaaa" }], promptSet: [{ name: "skill", hash: "bbbbbbbb" }] });
    expect(query.measurements).toEqual(["a.b"]);
    expect(query.view).toBe("table");
  });

  test("merges round-trip through the groupings page's link", () => {
    const runs = [run(), run({ promptSet: ["none", "b"] })];
    const merges = [{ axis: "promptSet" as const, keys: variantsOf(runs, "promptSet").map((v) => v.key) }];

    const link = taskHash("t", mergesAsItems(runs, merges));

    expect(link).toBe("#/task/t?same=promptSet:none@aaaaaaaa,none@bbbbbbbb");
    expect(mergesFromItems(runs, parseTaskQuery(link.split("?")[1]!))).toEqual(merges);
  });

  test("view settings replace the ones before", () => {
    const query = withViewSettings("g=promptSet:a@11&m=x&view=table", ["a.b", "c d"], "dots");

    expect(query).toBe("g=promptSet:a@11&m=a.b,c%20d");
    expect(parseCompareQuery(query).measurements).toEqual(["a.b", "c d"]);
  });

  test("a comparison's values of several items become the groupings page's merges", () => {
    const query = parseCompareQuery("codeState=x@11,x@22&g=promptSet:a@33&g=promptSet:b@44");

    expect(mergesOfQuery(query)).toEqual([{ axis: "codeState", items: [{ name: "x", hash: "11" }, { name: "x", hash: "22" }] }]);
  });
});

describe(resolveComparison, () => {
  test("each grouping gets the runs its items name, by hash prefix", () => {
    const runs = [run(), run(), run({ promptSet: ["skill", "b"] })];

    const { groupings } = resolveComparison(runs, parseCompareQuery("g=promptSet:none@aaaa&g=promptSet:skill@bb"));

    expect(groupings.map((g) => g.runs.length)).toEqual([2, 1]);
  });

  test("a prefix that matches two hashes is listed, not guessed", () => {
    const runs = [run({ promptSet: ["none", "a"] }), { ...run(), parameters: { ...run().parameters, promptSet: { name: "none", hash: `a${"b".repeat(63)}` } } }];

    const { ambiguous } = resolveComparison(runs, parseCompareQuery("g=promptSet:none@a"));

    expect(ambiguous.map((a) => a.matches.length)).toEqual([2]);
  });

  test("an item that names nothing is listed", () => {
    const { unknown } = resolveComparison([run()], parseCompareQuery("g=promptSet:gone@ff"));

    expect(unknown).toEqual([{ axis: "promptSet", item: { name: "gone", hash: "ff" } }]);
  });
});

describe("measurements", () => {
  const passes: TaskMetric = { key: "tests.pass", measurement: "tests", metric: "pass", metricHash: "h", stat: "rate", better: "higher" };
  const lines: TaskMetric = { key: "shape.lines", measurement: "shape", metric: "lines", metricHash: "h", stat: "median", better: "lower" };

  test("a run without the measurement is left out, not counted as a failure", () => {
    expect(groupingValue(passes, [run({}, { "tests.pass": 1 }), run({}, {})])).toEqual({ value: 1, covered: 1, runs: 2 });
  });

  test("a grouping with no runs that have it has no value", () => {
    const row = measurementRow(passes, [[run({}, { "tests.pass": 1 })], [run()]]);

    expect(row.values).toEqual([1, undefined]);
    expect(row.best).toBeUndefined();
  });

  test("best needs two groupings with data, and a single best value", () => {
    const one = [run({}, { "tests.pass": 1 })];
    const none = [run({}, { "tests.pass": 0 })];

    expect(measurementRow(passes, [none, one]).best).toBe(1);
    expect(measurementRow(passes, [one, one]).best).toBeUndefined();
  });

  test("a count is drawn from its lowest to its highest single run", () => {
    const row = measurementRow(lines, [[run({}, { "shape.lines": 4 }), run({}, { "shape.lines": 10 })], [run({}, { "shape.lines": 20 })]]);

    expect([row.lo, row.hi]).toEqual([4, 20]);
    expect(row.values).toEqual([7, 20]);
    expect(row.best).toBe(0);
  });

  test("rows are sorted biggest difference first", () => {
    const a = [run({}, { "tests.pass": 1, "shape.lines": 5 }), run({}, { "shape.lines": 15 })];
    const b = [run({}, { "tests.pass": 0, "shape.lines": 6 })];
    const c = [run({}, { "shape.lines": 14 })];

    expect(byDifference([measurementRow(lines, [a, b, c]), measurementRow(passes, [a, b, c])]).map((r) => r.metric.key)).toEqual(["tests.pass", "shape.lines"]);
  });
});

describe(stackRows, () => {
  test("marks too close to each other take different rows", () => {
    expect(stackRows([50, 50, 51, 90], 4)).toEqual([0, 1, 2, 0]);
  });

  test("a missing mark takes no row", () => {
    expect(stackRows([undefined, 10], 4)).toEqual([0, 0]);
  });
});

test("axisTicks: quarters of a rate, round numbers of a count", () => {
  expect(axisTicks("rate", 0, 1)).toEqual([0, 0.25, 0.5, 0.75, 1]);
  expect(axisTicks("number", 3, 21)).toEqual([5, 10, 15, 20]);
});

test("letter: A to Z, then AA", () => {
  expect([letter(0), letter(25), letter(26)]).toEqual(["A", "Z", "AA"]);
});

describe("sorting", () => {
  test("a parameter sorts by its name, then its hash", () => {
    const [b, a2, a1] = groupingsOf([run({ promptSet: ["b", "a"] }), run({ promptSet: ["a", "c"] }), run({ promptSet: ["a", "b"] })], []).toSorted((x, y) =>
      x.runs[0]!.name.localeCompare(y.runs[0]!.name, undefined, { numeric: true }),
    );

    const sorted = [b!, a2!, a1!].toSorted((x, y) => compareSortValues(axisSortKey(x, "promptSet"), axisSortKey(y, "promptSet")));

    expect(sorted.map((g) => g.variants.promptSet[0]!.hash[0])).toEqual(["b", "c", "a"]);
  });

  test("numbers compare as numbers, text in natural order", () => {
    expect([10, 9, 100].toSorted(compareSortValues)).toEqual([9, 10, 100]);
    expect(["node20", "node9"].toSorted(compareSortValues)).toEqual(["node9", "node20"]);
  });

  test("the sort round-trips through the link, and the default leaves it out", () => {
    const link = taskHash("t", [], { key: "promptSet", dir: 1 });

    expect(link).toBe("#/task/t?sort=promptSet:asc");
    expect(parseTaskSort(link.split("?")[1]!)).toEqual({ key: "promptSet", dir: 1 });
    expect(taskHash("t", [], { key: "runs", dir: -1 })).toBe("#/task/t");
  });

  test("a query without a sort gives the default", () => {
    expect(parseTaskSort("same=promptSet:a@1,a@2")).toEqual({ key: "runs", dir: -1 });
  });
});

describe("filters", () => {
  const key = (name: string, h: string) => `${name}@${hash(h)}`;

  test("leaves out the runs of a filtered-out value", () => {
    const runs = [run({ promptSet: ["skill", "b"] }), run(), run({ promptSet: ["skill", "c"] })];

    const left = filterRuns(runs, [{ axis: "promptSet", keys: [key("skill", "b")] }]);

    expect(left.map((r) => r.parameters.promptSet.hash[0])).toEqual(["a", "c"]);
  });

  test("filtering out none drops the column's filter", () => {
    expect(setFilter([{ axis: "promptSet", keys: ["x"] }], "promptSet", [])).toEqual([]);
  });

  test("filtering out a pooled value unsets every pool of that column", () => {
    const merges = [
      { axis: "promptSet" as const, keys: ["a", "b"] },
      { axis: "promptSet" as const, keys: ["c", "d"] },
      { axis: "codeState" as const, keys: ["a", "b"] },
    ];

    expect(mergesAfterFilter(merges, "promptSet", ["b"])).toEqual([{ axis: "codeState", keys: ["a", "b"] }]);
  });

  test("filtering out an unpooled value keeps the pools", () => {
    const merges = [{ axis: "promptSet" as const, keys: ["a", "b"] }];

    expect(mergesAfterFilter(merges, "promptSet", ["z"])).toEqual(merges);
  });

  test("filters round-trip through the link", () => {
    const runs = [run(), run({ promptSet: ["skill", "b"] })];
    const filters = [{ axis: "promptSet" as const, keys: [key("skill", "b")] }];

    const link = taskHash("t", [], undefined, mergesAsItems(runs, filters));

    expect(link).toBe("#/task/t?hide=promptSet:skill@bbbbbbbb");
    expect(filtersFromItems(runs, parseTaskFilters(link.split("?")[1]!))).toEqual(filters);
  });
});

describe(percentOn, () => {
  test("linear: as far along as the value is", () => {
    expect(percentOn("linear", 5, 0, 10)).toBe(50);
  });
  test("log: equal ratios are equal steps", () => {
    expect(percentOn("log", 10, 1, 100)).toBeCloseTo(50);
    expect(percentOn("log", 100, 1, 100)).toBeCloseTo(100);
  });
  test("log: zero and below sit at the start, from the smallest positive bound", () => {
    expect(percentOn("log", 0, 0, 100)).toBe(0);
    expect(percentOn("log", 1, 0, 100, 1)).toBe(0);
  });
  test("a range of one value puts it at the start", () => {
    expect(percentOn("log", 3, 3, 3)).toBe(0);
    expect(percentOn("linear", 3, 3, 3)).toBe(0);
  });
});

describe(extraModelId, () => {
  test("left out when the name already ends with it", () => {
    expect(extraModelId("claude/opus", "opus")).toBeUndefined();
  });
  test("kept when it says more than the name", () => {
    expect(extraModelId("claude/opus", "opus-1")).toBe("opus-1");
  });
});

describe(varyingTitle, () => {
  test("each varying parameter's label and name, a line each", () => {
    const [a] = groupingsOf([run({ promptSet: ["agents-md", hash("b")] })], []);
    expect(varyingTitle(a!, ["promptSet", "harnessModel"], "A")).toBe("A\nPrompt set: agents-md\nHarness · model: claude/opus");
  });
});
