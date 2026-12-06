import { afterAll, describe, expect, test } from "bun:test";
import { $ } from "bun";

const PLUGIN = Bun.fileURLToPath(new URL("./thunderjarPlugin.js", import.meta.url));
const OXLINT = Bun.fileURLToPath(new URL("../../node_modules/.bin/oxlint", import.meta.url));
const dir = (await $`mktemp -d`.text()).trim();

afterAll(async () => {
  await $`rm -rf ${dir}`;
});

await Bun.write(
  `${dir}/.oxlintrc.json`,
  JSON.stringify({ jsPlugins: [PLUGIN], categories: {}, rules: { "thunderjar/no-ambient-nondeterminism": "error" } }),
);

/** The lines of `source` that thunderjar/no-ambient-nondeterminism flags. */
async function flaggedLines(source: string): Promise<number[]> {
  await Bun.write(`${dir}/sample.ts`, source);
  const out = await $`${OXLINT} -c .oxlintrc.json --format unix sample.ts`.cwd(dir).nothrow().text();
  return [...out.matchAll(/^sample\.ts:(\d+):\d+: .*no-ambient-nondeterminism/gm)].map((m) => Number(m[1]));
}

const lines = (source: string) => source.trim().split("\n").length;

describe("thunderjar/no-ambient-nondeterminism", () => {
  test.each([
    ["the clock", `Date.now();\nnew Date();\nDate();\nperformance.now();\nsetTimeout(() => {}, 1);\nsetInterval(() => {}, 1);\nBun.sleep(1);\nBun.nanoseconds();`],
    ["randomness", `Math.random();\ncrypto.randomUUID();\ncrypto.getRandomValues(new Uint8Array(1));\nBun.randomUUIDv7();`],
    ["env", `process.env.HOME;\nprocess.argv;\nprocess.cwd();\nBun.env.HOME;\nimport.meta.env.HOME;\nBun.which("ls");`],
    ["files", `Bun.file("a.txt");\nBun.write("a.txt", "a");\nimport { Database } from "bun:sqlite";`],
    ["the shell", `Bun.$\`ls\`;\nBun.spawn(["ls"]);\nBun.spawnSync(["ls"]);`],
    ["the network", `fetch("https://example.com");\nglobalThis.fetch("https://example.com");\nnew WebSocket("wss://example.com");\nBun.serve({ fetch: () => new Response() });`],
    ["stdio", `process.stdout.write("a");\nprocess.stderr.write("a");\nprocess.stdin;\nBun.stdin;`],
  ])("flags %s", async (_, source) => {
    const expected = Array.from({ length: lines(source) }, (_, i) => i + 1);
    expect(await flaggedLines(source)).toEqual(expected);
  });

  test("flags each ambient import from bun", async () => {
    expect(await flaggedLines(`import {\n  $,\n  file,\n  hash,\n  spawn as run,\n} from "bun";`)).toEqual([2, 3, 5]);
  });

  test("allows what doesn't reach the outside", async () => {
    const source = `
new Date(0);
Date.parse("2020-01-01");
Math.max(1, 2);
Bun.hash("a");
import { hash } from "bun";
import type { Subprocess } from "bun";
const o = { fetch: 1, setTimeout: 2 };
o.fetch;
`;
    expect(await flaggedLines(source)).toEqual([]);
  });

  test("allows a local name that shadows a global", async () => {
    const source = `
function get(fetch: (url: string) => void, setTimeout: () => void) {
  fetch("https://example.com");
  setTimeout();
}
`;
    expect(await flaggedLines(source)).toEqual([]);
  });

  test("allows calls on an injected service", async () => {
    const source = `
function wait(clock: { now(): number; setTimeout(f: () => void, ms: number): void }) {
  clock.now();
  clock.setTimeout(() => {}, 1);
}
`;
    expect(await flaggedLines(source)).toEqual([]);
  });
});
