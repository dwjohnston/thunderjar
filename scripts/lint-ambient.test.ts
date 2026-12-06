import { describe, expect, it } from "bun:test";
import { ambientCategories, compare, isExempt } from "./lint-ambient";

describe(ambientCategories, () => {
  it("finds direct reads of the clock and randomness", () => {
    expect(ambientCategories("const t = Date.now() + Math.random();")).toEqual(["clock", "random"]);
  });

  it("finds ambient Bun imports and members", () => {
    expect(ambientCategories(`import { file, type BunFile } from "bun";\nBun.spawn([]);`)).toEqual(["files", "shell"]);
  });

  it("ignores comments and strings", () => {
    expect(ambientCategories(`// Date.now()\nconst s = "process.env";`)).toEqual([]);
  });

  it("allows a Date built from a value", () => {
    expect(ambientCategories("new Date(5)")).toEqual([]);
  });
});

describe(isExempt, () => {
  it("exempts tests and the exempt folders", () => {
    expect(isExempt("src/a/b.test.ts")).toBe(true);
    expect(isExempt("src/services/Clock/Clock.ts")).toBe(true);
    expect(isExempt("src/a/b.ts")).toBe(false);
  });
});

describe(compare, () => {
  it("reports new violations and stale exceptions", () => {
    expect(compare({ "a.ts": ["env"] }, {})).toHaveLength(1);
    expect(compare({}, { "a.ts": ["env"] })).toHaveLength(1);
    expect(compare({ "a.ts": ["env"] }, { "a.ts": ["env"] })).toEqual([]);
  });
});
