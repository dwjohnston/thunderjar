import { describe, expect, it } from "bun:test";
import { ambientUses, isExempt } from "./lint-ambient";

const kinds = (source: string, path = "src/foo/foo.ts") => ambientUses(path, source).map((u) => u.kind);

describe(ambientUses, () => {
  it("flags each kind of ambient access", () => {
    expect(kinds("const t = Date.now();")).toEqual(["clock"]);
    expect(kinds("const r = Math.random();")).toEqual(["random"]);
    expect(kinds("const h = process.env.HOME;")).toEqual(["env"]);
    expect(kinds("const f = Bun.file('a');")).toEqual(["files"]);
    expect(kinds("await $`ls`;")).toEqual(["shell"]);
    expect(kinds("await fetch(url);")).toEqual(["network"]);
    expect(kinds("process.stdout.write('x');")).toEqual(["stdio"]);
  });

  it("flags names imported from bun", () => {
    expect(kinds('import { file, $ } from "bun";')).toEqual(["files", "shell"]);
  });

  it("ignores comments and unrelated calls", () => {
    expect(kinds("// Date.now() is banned")).toEqual([]);
    expect(kinds("clock.now(); fs.read(p); this.fetch(x);")).toEqual([]);
    expect(kinds('import { describe } from "bun:test";')).toEqual([]);
  });
});

describe(isExempt, () => {
  it("exempts services, logging, the entry point and tests", () => {
    for (const p of ["src/services/Clock/Clock.ts", "src/log/logger.ts", "src/cli/index.ts", "src/a/a.test.ts", "src/testing/x.ts", "src/gauntlet/x/y.ts"]) {
      expect(isExempt(p)).toBe(true);
    }
    expect(isExempt("src/runNext/plan/plan.ts")).toBe(false);
  });
});
