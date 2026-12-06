import { describe, expect, it } from "bun:test";
import { ambientUses, isCheckedPath } from "./lint-ambient";

describe(ambientUses, () => {
  it("flags the clock", () => {
    expect(ambientUses("const t = Date.now();")).toEqual([{ line: 1, rule: "clock", text: "const t = Date.now();" }]);
  });
  it("flags env reads on the right line", () => {
    expect(ambientUses("a\nconst x = process.env.HOME;").map((u) => [u.line, u.rule])).toEqual([[2, "env"]]);
  });
  it("ignores comments and clean code", () => {
    expect(ambientUses("// Date.now()\nconst a = 1;")).toEqual([]);
  });
});

describe(isCheckedPath, () => {
  it("exempts services, log, the cli entry and tests", () => {
    expect(["src/services/Clock/Clock.ts", "src/log/logger.ts", "src/cli/index.ts", "src/a/a.test.ts"].some(isCheckedPath)).toBe(false);
  });
  it("checks other src files", () => {
    expect(isCheckedPath("src/docker/docker.ts")).toBe(true);
  });
});
