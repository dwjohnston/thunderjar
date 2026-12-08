import { $ } from "bun";
import { Database } from "bun:sqlite";
import { afterEach, describe, expect, test } from "bun:test";
import { TMP_DIR } from "../../testing/cli.ts";
import { SQL } from "bun";
import {
  type ContainerRunRecord,
  type ExecutionRecord,
  lazyRunDataStore,
  mergePurge,
  type PostrunPurge,
  postgresStore,
  setupPostgres,
  RunDataStoreError,
  sqliteStore,
  storeFileIn,
} from "./RunDataStore.ts";
import { TABLES } from "./relational/tables.ts";
import { DEFAULT_PROJECT, LATEST_VERSION, migratePostgres, migrateSqlite, migrations } from "./migrations.ts";

const dirs: string[] = [];
const dataDir = () => {
  const dir = `${TMP_DIR}/data-${crypto.randomUUID()}`;
  dirs.push(dir);
  return dir;
};

afterEach(async () => {
  for (const dir of dirs.splice(0)) await $`rm -rf ${dir}`.quiet();
});

const execution = (executionId: string, status: ExecutionRecord["status"] = "complete"): ExecutionRecord => ({
  executionId,
  testCase: "two-harnesses",
  task: "is-prime",
  startedAt: "2026-11-01T02:00:00.000Z",
  finishedAt: "2026-11-01T02:01:00.000Z",
  status,
  matrix: { shape: [1, 1, 1, 2, 1], permutations: 2, iterations: 1 },
});

const containerRun = (executionId: string, permutation: number, iteration: number): ContainerRunRecord => ({
  executionId,
  testCase: "two-harnesses",
  task: "is-prime",
  permutation,
  permutationHash: `${permutation}`.repeat(64),
  iteration,
  postrunImage: `thunderjar-postrun:${executionId}-${permutation}-${iteration}`,
  ranAt: "2026-11-01T02:00:00.000Z",
  parameters: {
    baseImage: { name: "node20", parameterHash: "a".repeat(64) },
    codeState: { name: "baseline", parameterHash: "b".repeat(64) },
    promptSet: { name: "snerk", parameterHash: "c".repeat(64) },
    harnessModel: { name: "fake-harness-alpha@1.0.0/fake-model-small", parameterHash: "d".repeat(64) },
    initialPrompt: { name: "plain", parameterHash: "e".repeat(64) },
  },
  harnessModel: { harness: "fake-harness-alpha", version: "1.0.0", model: "fake-model-small", modelId: "fake-model-small-001" },
  execution: { startedAt: 1793498400000, finishedAt: 1793498400250, exitCode: 0 },
  harnessResult: '{"model":"fake-model-small-001"}\n',
  result: {},
});

const PURGE: PostrunPurge = { purgedAt: "2026-11-19T09:00:00.000Z", from: "imageStore", reason: "held leaked keys" };

describe("mergePurge", () => {
  test("a run not purged before takes the purge as it is", () => {
    expect(mergePurge(undefined, PURGE)).toEqual(PURGE);
  });

  test("a run purged before keeps the earlier time, every place, and the newer reason, or else the older", () => {
    const later = { purgedAt: "2026-11-20T00:00:00.000Z", from: "daemon" } as const;
    expect(mergePurge(PURGE, later)).toEqual({ purgedAt: PURGE.purgedAt, from: "both", reason: "held leaked keys" });
    expect(mergePurge(later, PURGE)).toEqual({ ...PURGE, from: "both" });
    expect(mergePurge(PURGE, { ...PURGE, reason: "again" })).toEqual({ ...PURGE, reason: "again" });
    expect(mergePurge({ ...PURGE, from: "both" }, PURGE)).toEqual({ ...PURGE, from: "both" });
  });
});

const errorOf = (error: unknown) => (error instanceof RunDataStoreError ? { path: error.path, message: error.message } : error);

describe("sqliteStore", () => {
  test("a missing file is an empty store, and reading doesn't create it", async () => {
    const file = storeFileIn(dataDir());
    const store = sqliteStore(file, { project: "shop" });

    expect(await store.listExecutions()).toEqual([]);
    expect(await store.containerRunsOf("01kxxxxxxxxxxxxxxxxxxxxxxx")).toEqual([]);
    expect(await Bun.file(file).exists()).toBe(false);
  });

  test("the first write creates the file, and its folder; another store of the file reads what was written", async () => {
    const file = `${dataDir()}/nested/runs.sqlite`;
    const store = sqliteStore(file, { project: "shop" });
    const id = "01kfa1bgz0aaaaaaaaaaaaaaaa";

    await store.recordExecution(execution(id));
    await store.recordContainerRun(containerRun(id, 1, 1));
    await store.recordContainerRun(containerRun(id, 2, 1));

    const reopened = sqliteStore(file, { project: "shop" });
    expect(await reopened.listExecutions()).toEqual([execution(id)]);
    expect(await reopened.containerRunsOf(id)).toEqual([containerRun(id, 1, 1), containerRun(id, 2, 1)]);
  });

  test("recording an execution or a container run again replaces its record", async () => {
    const store = sqliteStore(storeFileIn(dataDir()), { project: "shop" });
    const id = "01kfa1bgz0aaaaaaaaaaaaaaaa";

    await store.recordExecution(execution(id, "running"));
    await store.recordExecution(execution(id, "failed"));
    await store.recordContainerRun(containerRun(id, 1, 1));
    await store.recordContainerRun({ ...containerRun(id, 1, 1), postrunImage: "again" });

    expect(await store.listExecutions()).toEqual([execution(id, "failed")]);
    expect((await store.containerRunsOf(id)).map((record) => record.postrunImage)).toEqual(["again"]);
  });

  test("lists executions newest first", async () => {
    const store = sqliteStore(storeFileIn(dataDir()), { project: "shop" });

    await store.recordExecution(execution("01kfa1bgz0bbbbbbbbbbbbbbbb"));
    await store.recordExecution(execution("01kfa1bgz1aaaaaaaaaaaaaaaa"));
    await store.recordExecution(execution("01kfa1bgz0aaaaaaaaaaaaaaaa"));

    expect((await store.listExecutions()).map((record) => record.executionId)).toEqual([
      "01kfa1bgz1aaaaaaaaaaaaaaaa",
      "01kfa1bgz0bbbbbbbbbbbbbbbb",
      "01kfa1bgz0aaaaaaaaaaaaaaaa",
    ]);
  });

  test("gives an execution's container runs by permutation, then iteration, and only its own", async () => {
    const store = sqliteStore(storeFileIn(dataDir()), { project: "shop" });
    const id = "01kfa1bgz0aaaaaaaaaaaaaaaa";
    const other = "01kfa1bgz0bbbbbbbbbbbbbbbb";

    for (const [p, i] of [[10, 1], [2, 2], [2, 1], [1, 10], [1, 2]] as const) await store.recordContainerRun(containerRun(id, p, i));
    await store.recordContainerRun(containerRun(other, 1, 1));

    expect((await store.containerRunsOf(id)).map((record) => [record.permutation, record.iteration])).toEqual([
      [1, 2],
      [1, 10],
      [2, 1],
      [2, 2],
      [10, 1],
    ]);
  });

  test("a file from before the relational tables is deleted on first use, saying so once, and the store starts empty", async () => {
    const file = storeFileIn(dataDir());
    await $`mkdir -p ${file.slice(0, file.lastIndexOf("/"))}`.quiet();
    const old = new Database(file);
    migrateSqlite(old, migrations.filter((m) => m.id < 4));
    old.run("INSERT INTO executions (execution_id, record) VALUES ('01kfa1bgz0aaaaaaaaaaaaaaaa', '{}')");
    old.close();
    const deleted: string[] = [];
    const store = sqliteStore(file, { project: "shop", onDeleted: (path) => deleted.push(path) });

    expect(await store.listExecutions()).toEqual([]);
    expect(await Bun.file(file).exists()).toBe(false);
    await store.recordExecution(execution("01kfa1bgz1aaaaaaaaaaaaaaaa"));
    expect(await store.listExecutions()).toEqual([execution("01kfa1bgz1aaaaaaaaaaaaaaaa")]);
    expect(deleted).toEqual([file]);
  });

  test("a file written before migrations, with only the record tables, is deleted too", async () => {
    const file = storeFileIn(dataDir());
    await $`mkdir -p ${file.slice(0, file.lastIndexOf("/"))}`.quiet();
    const old = new Database(file);
    old.run("CREATE TABLE executions (execution_id TEXT PRIMARY KEY, record TEXT NOT NULL)");
    old.close();
    const deleted: string[] = [];

    await sqliteStore(file, { project: "shop", onDeleted: (path) => deleted.push(path) }).check();

    expect(deleted).toEqual([file]);
  });

  test("a file at the latest version is kept", async () => {
    const file = storeFileIn(dataDir());
    await sqliteStore(file, { project: "shop" }).recordExecution(execution("01kfa1bgz0aaaaaaaaaaaaaaaa"));
    const deleted: string[] = [];

    expect(await sqliteStore(file, { project: "shop", onDeleted: (path) => deleted.push(path) }).listExecutions()).toEqual([execution("01kfa1bgz0aaaaaaaaaaaaaaaa")]);
    expect(deleted).toEqual([]);
  });

  test("the record tables can no longer be written to", async () => {
    const file = storeFileIn(dataDir());
    await sqliteStore(file, { project: "shop" }).recordExecution(execution("01kfa1bgz0aaaaaaaaaaaaaaaa"));
    const db = new Database(file);

    try {
      expect(() => db.run("INSERT INTO executions (execution_id, record) VALUES ('x', '{}')")).toThrow(/read-only/);
      expect(() => db.run("INSERT INTO container_runs (execution_id, permutation, iteration, record) VALUES ('x', 1, 1, '{}')")).toThrow(/read-only/);
    } finally {
      db.close();
    }
  });

  test("marks an execution's postrun images purged, all or only some, leaving other executions and the rest of each record as they were", async () => {
    const file = storeFileIn(dataDir());
    const store = sqliteStore(file, { project: "shop" });
    const id = "01kfa1bgz0aaaaaaaaaaaaaaaa";
    const other = "01kfa1bgz0bbbbbbbbbbbbbbbb";
    for (const [p, i] of [[1, 1], [1, 2], [2, 1]] as const) await store.recordContainerRun(containerRun(id, p, i));
    await store.recordContainerRun(containerRun(other, 1, 1));

    const some = await store.markPostrunsPurged(id, PURGE, [{ permutation: 1, iteration: 2 }, { permutation: 9, iteration: 9 }]);
    expect(some).toEqual([{ ...containerRun(id, 1, 2), postrunPurge: PURGE }]);
    expect((await sqliteStore(file, { project: "shop" }).containerRunsOf(id)).map((run) => run.postrunPurge)).toEqual([undefined, PURGE, undefined]);

    expect(await store.markPostrunsPurged(id, PURGE)).toHaveLength(3);
    expect(await sqliteStore(file, { project: "shop" }).containerRunsOf(id)).toEqual([[1, 1], [1, 2], [2, 1]].map(([p, i]) => ({ ...containerRun(id, p!, i!), postrunPurge: PURGE })));
    expect(await store.containerRunsOf(other)).toEqual([containerRun(other, 1, 1)]);
  });

  test("marking runs purged again is harmless: the purges merge", async () => {
    const store = sqliteStore(storeFileIn(dataDir()), { project: "shop" });
    const id = "01kfa1bgz0aaaaaaaaaaaaaaaa";
    await store.recordContainerRun(containerRun(id, 1, 1));

    await store.markPostrunsPurged(id, PURGE);
    await store.markPostrunsPurged(id, PURGE);
    expect((await store.containerRunsOf(id))[0]!.postrunPurge).toEqual(PURGE);

    await store.markPostrunsPurged(id, { purgedAt: "2026-11-20T00:00:00.000Z", from: "daemon" });
    expect((await store.containerRunsOf(id))[0]!.postrunPurge).toEqual({ ...PURGE, from: "both" });
  });

  test("marking runs purged in a missing file marks none, and doesn't create it", async () => {
    const file = storeFileIn(dataDir());

    expect(await sqliteStore(file, { project: "shop" }).markPostrunsPurged("01kfa1bgz0aaaaaaaaaaaaaaaa", PURGE)).toEqual([]);
    expect(await Bun.file(file).exists()).toBe(false);
  });

  test("a file that isn't a store is a RunDataStoreError naming it", async () => {
    const file = storeFileIn(dataDir());
    await Bun.write(file, "not a database, just some text that is long enough to be a header and more");

    expect(await sqliteStore(file, { project: "shop" }).listExecutions().catch(errorOf)).toEqual({ path: file, message: expect.any(String) });
    expect(await sqliteStore(file, { project: "shop" }).recordExecution(execution("01kfa1bgz0aaaaaaaaaaaaaaaa")).catch(errorOf)).toEqual({ path: file, message: expect.any(String) });
  });
});

// Against a real Postgres, only with THUNDERJAR_POSTGRES_URL set to one it may create and drop
// schemas in, e.g. `THUNDERJAR_POSTGRES_URL=postgres://postgres@localhost/postgres bun test runDataStore`.
// Each test gets its own schema, so they don't see each other's records.
const POSTGRES_URL = Bun.env.THUNDERJAR_POSTGRES_URL;

describe.skipIf(!POSTGRES_URL)("postgresStore", () => {
  const schemas: string[] = [];
  /** A URL for a fresh schema of the test database, set up with empty tables, dropped after the test. */
  const freshDatabase = async () => {
    const schema = `tj_test_${crypto.randomUUID().replaceAll("-", "")}`;
    schemas.push(schema);
    await setupPostgres(POSTGRES_URL!, schema);
    const url = new URL(POSTGRES_URL!);
    url.searchParams.set("options", `-c search_path=${schema}`);
    return url.toString();
  };

  afterEach(async () => {
    const admin = new SQL(POSTGRES_URL!);
    for (const schema of schemas.splice(0)) await admin.unsafe(`DROP SCHEMA IF EXISTS ${schema}, ${schema}_viewer CASCADE`);
    await admin.close();
  });

  test("setupPostgres creates the schema, if it's missing, and the store's tables in it; running it again is harmless", async () => {
    const schema = `tj_test_${crypto.randomUUID().replaceAll("-", "")}`;
    schemas.push(schema);

    await setupPostgres(POSTGRES_URL!, schema);
    await setupPostgres(POSTGRES_URL!, schema);

    const admin = new SQL(POSTGRES_URL!);
    const [tables] = await admin`SELECT to_regclass(${`${schema}.thunderjar_executions`}) IS NOT NULL AS executions,
      to_regclass(${`${schema}.thunderjar_container_runs`}) IS NOT NULL AS container_runs`;
    await admin.close();
    expect(tables).toEqual({ executions: true, container_runs: true });
  });

  test("a role granted only the viewer schema reads the executions, summaries, container runs and their rows, but not the tables", async () => {
    const schema = `tj_test_${crypto.randomUUID().replaceAll("-", "")}`;
    schemas.push(schema);
    await setupPostgres(POSTGRES_URL!, schema);
    const store = postgresStore(POSTGRES_URL!, "test db", { project: "shop", schema });
    const id = "01kfa1bgz0aaaaaaaaaaaaaaaa";
    const totals = { runs: 1, withTokens: 0, withCost: 0 };
    await store.recordExecution(execution(id));
    await store.recordContainerRun(containerRun(id, 1, 1));
    await store.recordSummary(id, { summary: { note: "saved" } as never, totals });

    const admin = new SQL(POSTGRES_URL!);
    const reader = `${schema}_reader`;
    try {
      // What's granted to Supabase's anon role, by hand.
      await admin.unsafe(`CREATE ROLE ${reader}`);
      await admin.unsafe(`GRANT USAGE ON SCHEMA ${schema}_viewer TO ${reader}`);
      await admin.unsafe(`GRANT SELECT ON ALL TABLES IN SCHEMA ${schema}_viewer TO ${reader}`);
      const asReader = (query: string) =>
        admin.begin(async (tx) => {
          await tx.unsafe(`SET LOCAL ROLE ${reader}`);
          return [...(await tx.unsafe(query))];
        });

      const [listed] = await asReader(`SELECT execution_id, task, status, totals FROM ${schema}_viewer.executions`);
      expect(listed).toEqual({ execution_id: id, task: "is-prime", status: "complete", totals });
      expect(await asReader(`SELECT execution_id, summary FROM ${schema}_viewer.execution_summaries`)).toEqual([{ execution_id: id, summary: { note: "saved" } }]);
      expect(await asReader(`SELECT container_run_id, permutation, iteration FROM ${schema}_viewer.container_runs`)).toEqual([
        { container_run_id: `${id}-h11111111-i00`, permutation: 1, iteration: 1 },
      ]);
      expect(await asReader(`SELECT execution_id, axis FROM ${schema}_viewer.permutation_parameters WHERE axis = 'promptSet'`)).toEqual([{ execution_id: id, axis: "promptSet" }]);
      expect(await asReader(`SELECT execution_id, permutation_hash FROM ${schema}_viewer.permutations`)).toEqual([{ execution_id: id, permutation_hash: "1".repeat(64) }]);
      expect(await asReader(`SELECT execution_id, turn FROM ${schema}_viewer.turns`)).toEqual([{ execution_id: id, turn: 1 }]);
      expect(await asReader(`SELECT execution_id FROM ${schema}_viewer.token_costs`)).toEqual([]);
      expect(await asReader(`SELECT execution_id FROM ${schema}_viewer.measures`)).toEqual([]);
      expect(await asReader(`SELECT * FROM ${schema}.thunderjar_executions`).catch((e: Error) => e.message)).toContain("permission denied");
    } finally {
      await admin.unsafe(`DROP SCHEMA IF EXISTS ${schema}, ${schema}_viewer CASCADE`);
      await admin.unsafe(`DROP ROLE IF EXISTS ${reader}`);
      await admin.close();
    }
  });

  test("a role granted only the viewer schema reads each task's description, metric groups, their metrics, and runs' current metric values", async () => {
    const schema = `tj_test_${crypto.randomUUID().replaceAll("-", "")}`;
    schemas.push(schema);
    await setupPostgres(POSTGRES_URL!, schema);
    const store = postgresStore(POSTGRES_URL!, "test db", { project: "shop", schema });
    const id = "01kfa1bgz0aaaaaaaaaaaaaaaa";
    const measured = { ...containerRun(id, 1, 1), result: { tests: { instrument: "shell", contentHash: "m", measuredAt: "2026-11-01T02:02:00.000Z", outcome: { outcome: "measured" as const, data: 0 }, collectorsVersion: 3 } } };
    await store.recordExecution(execution(id));
    await store.recordContainerRun(measured);
    await store.recordScores({
      task: "is-prime",
      description: "Write isPrime.",
      measurements: [{ task: "is-prime", measurement: "tests", measurementHash: "m", instrument: "shell", config: {} }],
      metrics: [{ task: "is-prime", measurement: "tests", metric: "passes", metricHash: "p", measurementHash: "m", stat: "rate", scoreSource: "<default score>" }],
      runs: [{ containerRunId: `${id}-h11111111-i00`, pass: 1, metricsHash: "h", scoredAt: "2026-12-01T00:00:00.000Z", values: [{ measurement: "tests", metric: "passes", metricHash: "p", outcome: "scored", value: 1 }] }],
    });

    const admin = new SQL(POSTGRES_URL!);
    const reader = `${schema}_reader`;
    try {
      await admin.unsafe(`CREATE ROLE ${reader}`);
      await admin.unsafe(`GRANT USAGE ON SCHEMA ${schema}_viewer TO ${reader}`);
      await admin.unsafe(`GRANT SELECT ON ALL TABLES IN SCHEMA ${schema}_viewer TO ${reader}`);
      const asReader = (query: string) =>
        admin.begin(async (tx) => {
          await tx.unsafe(`SET LOCAL ROLE ${reader}`);
          return [...(await tx.unsafe(query))];
        });

      expect(await asReader(`SELECT * FROM ${schema}_viewer.tasks`)).toEqual([{ project: "shop", task: "is-prime", description: "Write isPrime." }]);
      expect(await asReader(`SELECT * FROM ${schema}_viewer.harnesses`)).toEqual([{ project: "shop", harness: "fake-harness-alpha", collectors_version: 3 }]);
      expect(await asReader(`SELECT * FROM ${schema}_viewer.metric_groups`)).toEqual([{ project: "shop", task: "is-prime", metrics_hash: "h", latest_execution_id: id, runs: 1 }]);
      expect(await asReader(`SELECT metrics_hash, measurement, metric, metric_hash, stat FROM ${schema}_viewer.group_metrics`)).toEqual([
        { metrics_hash: "h", measurement: "tests", metric: "passes", metric_hash: "p", stat: "rate" },
      ]);
      expect(await asReader(`SELECT execution_id, metric, value FROM ${schema}_viewer.metric_values`)).toEqual([{ execution_id: id, metric: "passes", value: 1 }]);
    } finally {
      await admin.unsafe(`DROP SCHEMA IF EXISTS ${schema}, ${schema}_viewer CASCADE`);
      await admin.unsafe(`DROP ROLE IF EXISTS ${reader}`);
      await admin.close();
    }
  });

  test("setupPostgres creates the tables in a schema that exists, as a role that owns it but may not create schemas", async () => {
    const schema = `tj_test_${crypto.randomUUID().replaceAll("-", "")}`;
    schemas.push(schema);
    const admin = new SQL(POSTGRES_URL!);
    await admin.unsafe(`CREATE ROLE ${schema} LOGIN PASSWORD 'owner'`);
    await admin.unsafe(`CREATE SCHEMA ${schema} AUTHORIZATION ${schema}`);
    // Its viewer schema too, which migration 2 can't create as the connecting role.
    await admin.unsafe(`CREATE SCHEMA ${schema}_viewer AUTHORIZATION ${schema}`);
    const owner = new URL(POSTGRES_URL!);
    owner.username = schema;
    owner.password = "owner";

    try {
      expect(await setupPostgres(owner.toString(), schema).then(() => "set up", (error: Error) => error.message)).toBe("set up");
      const [{ tables }] = await admin`SELECT count(*)::int AS tables FROM information_schema.tables WHERE table_schema = ${schema}`;
      // The record tables, summaries, migrations, and the relational tables.
      expect(tables).toBe(4 + TABLES.length);
    } finally {
      await admin.unsafe(`DROP SCHEMA IF EXISTS ${schema}, ${schema}_viewer CASCADE`);
      await admin.unsafe(`DROP ROLE ${schema}`);
      await admin.close();
    }
  });

  test("a store with a schema records into, and reads from, that schema's tables", async () => {
    const schema = `tj_test_${crypto.randomUUID().replaceAll("-", "")}`;
    schemas.push(schema);
    await setupPostgres(POSTGRES_URL!, schema);
    const id = "01kfa1bgz0aaaaaaaaaaaaaaaa";

    await postgresStore(POSTGRES_URL!, "test db", { project: "shop", schema }).recordExecution(execution(id));

    const admin = new SQL(POSTGRES_URL!);
    const rows = await admin.unsafe(`SELECT execution_id FROM "${schema}".thunderjar_executions_v2`);
    await admin.close();
    expect(rows.map((row: { execution_id: string }) => row.execution_id)).toEqual([id]);
  });

  test("a store whose tables aren't set up says to run db migrate, and creates nothing", async () => {
    const schema = `tj_test_${crypto.randomUUID().replaceAll("-", "")}`;
    schemas.push(schema);
    const admin = new SQL(POSTGRES_URL!);
    await admin.unsafe(`CREATE SCHEMA ${schema}`);
    const store = postgresStore(POSTGRES_URL!, "test db", { project: "shop", schema, adminUrlEnv: "TJ_ADMIN_URL", retryDelaysMs: [] });

    expect(await store.check().catch(errorOf)).toEqual({
      path: "test db",
      message: `Thunderjar's tables in the ${schema} schema aren't set up, or were set up before migrations.\nRun \`thunderjar db migrate\` with TJ_ADMIN_URL set, to set them up.`,
    });
    const [{ tables }] = await admin`SELECT count(*)::int AS tables FROM information_schema.tables WHERE table_schema = ${schema}`;
    await admin.close();
    expect(tables).toBe(0);
  });

  test("a store set up before migrations existed is brought up to date by setupPostgres, its records copied into the relational tables", async () => {
    const schema = `tj_test_${crypto.randomUUID().replaceAll("-", "")}`;
    schemas.push(schema);
    const id = "01kfa1bgz0aaaaaaaaaaaaaaaa";
    const admin = new SQL(POSTGRES_URL!);
    // As it was before migrations: only the first migration's tables.
    await migratePostgres(POSTGRES_URL!, schema, migrations.filter((m) => m.id === 1));
    await admin.unsafe(`DROP TABLE "${schema}".thunderjar_migrations`);
    await admin.unsafe(`INSERT INTO "${schema}".thunderjar_executions (execution_id, record) VALUES ($1, $2::text::jsonb)`, [id, JSON.stringify(execution(id))]);
    expect(await postgresStore(POSTGRES_URL!, "test db", { project: "shop", schema, retryDelaysMs: [] }).check().catch(errorOf)).toMatchObject({ message: expect.stringContaining("before migrations") });

    await setupPostgres(POSTGRES_URL!, schema);

    await admin.close();
    // Recorded before projects, so the default project's.
    expect(await postgresStore(POSTGRES_URL!, "test db", { project: DEFAULT_PROJECT, schema }).listExecutions()).toEqual([execution(id)]);
    expect(await postgresStore(POSTGRES_URL!, "test db", { project: "shop", schema }).listExecutions()).toEqual([]);
  });

  test("a store migrated by a newer thunderjar is refused, until this one is upgraded, and db migrate refuses it too", async () => {
    const schema = `tj_test_${crypto.randomUUID().replaceAll("-", "")}`;
    schemas.push(schema);
    await setupPostgres(POSTGRES_URL!, schema);
    const admin = new SQL(POSTGRES_URL!);
    await admin.unsafe(`INSERT INTO "${schema}".thunderjar_migrations (id, name) VALUES (999, 'from the future')`);
    await admin.close();

    expect(await postgresStore(POSTGRES_URL!, "test db", { project: "shop", schema, retryDelaysMs: [] }).listExecutions().catch(errorOf)).toEqual({
      path: "test db",
      message: `The run data store is at version 999, migrated by a newer thunderjar; this one knows up to version ${LATEST_VERSION}.\nUpgrade thunderjar in this project before using it.`,
    });
    expect(await setupPostgres(POSTGRES_URL!, schema).catch((error: Error) => error.message)).toStartWith("The run data store is at version 999");
  });

  test("an empty database is an empty store", async () => {
    const store = postgresStore(await freshDatabase(), "test db", { project: "shop" });

    expect(await store.listExecutions()).toEqual([]);
    expect(await store.containerRunsOf("01kxxxxxxxxxxxxxxxxxxxxxxx")).toEqual([]);
  });

  test("records and replaces executions and container runs; another store of the database reads them, in order", async () => {
    const url = await freshDatabase();
    const store = postgresStore(url, "test db", { project: "shop" });
    const id = "01kfa1bgz0aaaaaaaaaaaaaaaa";
    const other = "01kfa1bgz1aaaaaaaaaaaaaaaa";

    await store.recordExecution(execution(id, "running"));
    await store.recordExecution(execution(id, "complete"));
    await store.recordExecution(execution(other));
    for (const [p, i] of [[10, 1], [2, 1], [1, 10], [1, 2]] as const) await store.recordContainerRun(containerRun(id, p, i));
    await store.recordContainerRun({ ...containerRun(id, 2, 1), postrunImage: "again" });
    await store.recordContainerRun(containerRun(other, 1, 1));

    const reopened = postgresStore(url, "test db", { project: "shop" });
    expect(await reopened.listExecutions()).toEqual([execution(other), execution(id, "complete")]);
    const runs = await reopened.containerRunsOf(id);
    expect(runs.map((record) => [record.permutation, record.iteration])).toEqual([[1, 2], [1, 10], [2, 1], [10, 1]]);
    expect(runs[2]).toEqual({ ...containerRun(id, 2, 1), postrunImage: "again" });
  });

  test("marks an execution's postrun images purged, all or only some; marking again merges", async () => {
    const url = await freshDatabase();
    const store = postgresStore(url, "test db", { project: "shop" });
    const id = "01kfa1bgz0aaaaaaaaaaaaaaaa";
    const other = "01kfa1bgz1aaaaaaaaaaaaaaaa";
    for (const [p, i] of [[1, 1], [1, 2], [2, 1]] as const) await store.recordContainerRun(containerRun(id, p, i));
    await store.recordContainerRun(containerRun(other, 1, 1));

    expect(await store.markPostrunsPurged(id, PURGE, [{ permutation: 1, iteration: 2 }])).toEqual([{ ...containerRun(id, 1, 2), postrunPurge: PURGE }]);
    expect((await store.containerRunsOf(id)).map((run) => run.postrunPurge)).toEqual([undefined, PURGE, undefined]);

    expect(await store.markPostrunsPurged(id, { purgedAt: "2026-11-20T00:00:00.000Z", from: "daemon" })).toHaveLength(3);
    const reopened = postgresStore(url, "test db", { project: "shop" });
    expect((await reopened.containerRunsOf(id)).map((run) => run.postrunPurge)).toEqual([
      { purgedAt: "2026-11-20T00:00:00.000Z", from: "daemon" },
      { ...PURGE, from: "both" },
      { purgedAt: "2026-11-20T00:00:00.000Z", from: "daemon" },
    ]);
    expect(await reopened.containerRunsOf(other)).toEqual([containerRun(other, 1, 1)]);
  });
});

test("check passes for a SQLite store with no file yet, without creating it, and fails for a file that isn't a store", async () => {
  const file = storeFileIn(dataDir());

  await sqliteStore(file, { project: "shop" }).check();
  expect(await Bun.file(file).exists()).toBe(false);

  await Bun.write(file, "not a database, just some text that is long enough to be a header and more");
  expect(await sqliteStore(file, { project: "shop" }).check().catch(errorOf)).toEqual({ path: file, message: expect.any(String) });
});

test("check fails for a Postgres that can't be reached, after trying again once per retry delay", async () => {
  const store = postgresStore("postgres://user:secret@127.0.0.1:1/none", "Postgres at $THUNDERJAR_DB_URL", { project: "shop", retryDelaysMs: [30, 30] });
  const startedAt = Date.now();

  expect(await store.check().catch(errorOf)).toEqual({ path: "Postgres at $THUNDERJAR_DB_URL", message: expect.any(String) });
  expect(Date.now() - startedAt).toBeGreaterThanOrEqual(60);
});

test("a Postgres that can't be reached is a RunDataStoreError named by its label, not its URL", async () => {
  const store = postgresStore("postgres://user:secret@127.0.0.1:1/none", "Postgres at $THUNDERJAR_DB_URL", { project: "shop" });

  expect(await store.listExecutions().catch(errorOf)).toEqual({ path: "Postgres at $THUNDERJAR_DB_URL", message: expect.any(String) });
});

describe("lazyRunDataStore", () => {
  test("opens its store on the first call, not when built, and only once", async () => {
    let opens = 0;
    const store = lazyRunDataStore(async () => {
      opens++;
      return sqliteStore(storeFileIn(dataDir()), { project: "shop" });
    });
    expect(opens).toBe(0);

    await store.recordExecution(execution("01kfa1bgz0aaaaaaaaaaaaaaaa"));
    expect(await store.listExecutions()).toEqual([execution("01kfa1bgz0aaaaaaaaaaaaaaaa")]);
    expect(opens).toBe(1);
  });

  test("a store that can't be opened throws on use, not when built", async () => {
    const store = lazyRunDataStore(async () => {
      throw new RunDataStoreError("Postgres at $THUNDERJAR_DB_URL", "not set");
    });
    await expect(store.check()).rejects.toBeInstanceOf(RunDataStoreError);
  });
});
