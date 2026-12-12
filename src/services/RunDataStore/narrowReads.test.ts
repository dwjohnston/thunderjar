// The narrow reads, `getExecution` and `executionsPage`, against every store: the fake, and the relational stores on SQLite, and on Postgres when THUNDERJAR_POSTGRES_URL names one it may create and drop schemas in.
import { $, SQL } from "bun";
import { afterEach, describe, expect, test } from "bun:test";
import { TMP_DIR } from "../../testing/cli.ts";
import { FakeRunDataStore } from "./FakeRunDataStore.ts";
import { relationalPostgresStore, relationalSqliteStore } from "./relational/relationalStore.ts";
import { type ContainerRunRecord, type ExecutionRecord, type RunDataStore, setupPostgres, storeFileIn } from "./RunDataStore.ts";

const POSTGRES_URL = Bun.env.THUNDERJAR_POSTGRES_URL;

const dirs: string[] = [];
const schemas: string[] = [];
afterEach(async () => {
  for (const dir of dirs.splice(0)) await $`rm -rf ${dir}`.quiet();
  if (schemas.length === 0) return;
  const admin = new SQL(POSTGRES_URL!);
  for (const schema of schemas.splice(0)) await admin.unsafe(`DROP SCHEMA IF EXISTS ${schema}, ${schema}_viewer CASCADE`);
  await admin.close();
});

const stores: [string, () => Promise<RunDataStore>][] = [
  ["FakeRunDataStore", async () => new FakeRunDataStore()],
  [
    "relationalSqliteStore",
    async () => {
      const dir = `${TMP_DIR}/data-${crypto.randomUUID()}`;
      dirs.push(dir);
      return relationalSqliteStore(storeFileIn(dir), { project: "shop" });
    },
  ],
  ...(POSTGRES_URL === undefined
    ? []
    : ([
        [
          "relationalPostgresStore",
          async () => {
            const schema = `tj_test_${crypto.randomUUID().replaceAll("-", "")}`;
            schemas.push(schema);
            await setupPostgres(POSTGRES_URL, schema);
            return relationalPostgresStore(POSTGRES_URL, "test database", { project: "shop", schema, retryDelaysMs: [] });
          },
        ],
      ] as [string, () => Promise<RunDataStore>][])),
];

const execution = (executionId: string, task = "is-prime"): ExecutionRecord => ({
  executionId,
  testCase: "two-harnesses",
  task,
  startedAt: "2026-11-01T02:00:00.000Z",
  status: "complete",
  matrix: { shape: [1, 1, 1, 1, 1], permutations: 1, iterations: 2 },
});

const run = (executionId: string, iteration: number, costUsd: number): ContainerRunRecord => ({
  executionId,
  testCase: "two-harnesses",
  task: "is-prime",
  permutation: 1,
  permutationHash: "1".repeat(64),
  iteration,
  postrunImage: `thunderjar-postrun:${executionId}-1-${iteration}`,
  ranAt: "2026-11-01T02:00:00.000Z",
  parameters: {
    baseImage: { name: "node20", parameterHash: "a".repeat(64) },
    codeState: { name: "baseline", parameterHash: "b".repeat(64) },
    promptSet: { name: "snerk", parameterHash: "c".repeat(64) },
    harnessModel: { name: "alpha@1.0.0/small", parameterHash: "d".repeat(64) },
    initialPrompt: { name: "plain", parameterHash: "e".repeat(64) },
  },
  harnessModel: { harness: "alpha", version: "1.0.0", modelId: "small-001" },
  execution: { startedAt: 1, finishedAt: 2, exitCode: 0 },
  harnessResult: null,
  tokenCosts: { outcome: "collected", models: [{ model: "small-001", inputTokens: 10, outputTokens: 5, cacheCreationTokens: 0, cacheReadTokens: 0, costUsd }] },
  result: {},
});

for (const [name, create] of stores) {
  describe(`${name} narrow reads`, () => {
    test("getExecution finds one execution by its ID, or nothing", async () => {
      const store = await create();
      await store.recordExecution(execution("01A"));
      await store.recordExecution(execution("01B"));

      expect(await store.getExecution("01B")).toEqual(execution("01B"));
      expect(await store.getExecution("01Z")).toBeUndefined();
    });

    test("executionsPage lists a page, newest first, with how many match and each one's totals", async () => {
      const store = await create();
      for (const id of ["01A", "01B", "01C"]) await store.recordExecution(execution(id));
      await store.recordExecution(execution("01D", "wait"));
      await store.recordContainerRun(run("01B", 1, 0.5));
      await store.recordContainerRun(run("01B", 2, 0.25));

      const page = await store.executionsPage({ offset: 1, limit: 2, task: "is-prime" });

      expect(page.total).toBe(3);
      expect(page.items.map((e) => e.executionId)).toEqual(["01B", "01A"]);
      expect(page.items[0]?.totals).toMatchObject({ runs: 2, costUsd: 0.75 });
      expect(page.items[1]?.totals).toMatchObject({ runs: 0 });
    });

    test("executionsPage takes a finished execution's totals from its saved summary, not its runs", async () => {
      const store = await create();
      await store.recordExecution(execution("01A"));
      await store.recordContainerRun(run("01A", 1, 0.5));
      const saved = { runs: 7, clean: 7, withTokens: 0, withCost: 0 };
      await store.recordSummary("01A", { summary: {} as never, totals: saved });

      const page = await store.executionsPage({ offset: 0, limit: 10 });

      expect(page.items[0]?.totals).toEqual(saved);
    });

    test("executionsPage of every task", async () => {
      const store = await create();
      await store.recordExecution(execution("01A"));
      await store.recordExecution(execution("01B", "wait"));

      const page = await store.executionsPage({ offset: 0, limit: 10 });

      expect({ total: page.total, ids: page.items.map((e) => e.executionId) }).toEqual({ total: 2, ids: ["01B", "01A"] });
    });
  });
}
