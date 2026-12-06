import { $ } from "bun";
import { afterAll, describe, expect, test } from "bun:test";

const PLUGIN = Bun.fileURLToPath(new URL("./thunderjar-plugin.js", import.meta.url));
const OXLINT = Bun.fileURLToPath(new URL("../../node_modules/.bin/oxlint", import.meta.url));
const dir = `${Bun.env.TMPDIR ?? "/tmp"}/thunderjar-plugin-test-${process.pid}`;
afterAll(async () => {
  await $`rm -rf ${dir}`;
});

/** The names this rule reports in `source`, e.g. ["`Date.now`"]. */
async function flagged(source: string): Promise<string[]> {
  await Bun.write(`${dir}/.oxlintrc.json`, JSON.stringify({ jsPlugins: [PLUGIN], rules: { "thunderjar/no-ambient-nondeterminism": "error" } }));
  await Bun.write(`${dir}/a.ts`, source);
  const out = await $`${OXLINT} -f unix a.ts`.cwd(dir).nothrow().text();
  return [...out.matchAll(/: (.+?) reaches/g)].map((m) => m[1]!);
}

describe("no-ambient-nondeterminism", () => {
  test("flags the clock, randomness, env, files, shell, network and stdio", async () => {
    const source = [
      `import { $, file } from "bun";`,
      `export const a = [Date.now(), new Date(), Math.random(), crypto.randomUUID()];`,
      `export const b = [Bun.env.HOME, process.argv, Bun.write("x", ""), fetch("u"), globalThis.fetch];`,
    ].join("\n");
    expect(await flagged(source)).toEqual([
      '`$` from "bun"',
      '`file` from "bun"',
      "`Date.now`",
      "`new Date()`",
      "`Math.random`",
      "`crypto.randomUUID`",
      "`Bun.env`",
      "`process`",
      "`Bun.write`",
      "`fetch`",
      "`globalThis.fetch`",
    ]);
  });

  test("allows local bindings, types, keys and dates from a value", async () => {
    const source = [
      `import type { file } from "bun";`,
      `type Timer = ReturnType<typeof setTimeout>;`,
      `export const keys = { process: 1, fetch() {} };`,
      `export function f(process: { env: string }) { return [process.env, new Date(5)]; }`,
      `export type { Timer, file };`,
    ].join("\n");
    expect(await flagged(source)).toEqual([]);
  });
});
