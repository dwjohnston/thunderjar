/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Supervising engineer: David Johnston
 *
 *
 * Humans: add your notes here
 *
 *
 */

// Projects that share a run data store, on SQLite, and on Postgres when THUNDERJAR_POSTGRES_URL
// names one it may create and drop schemas and roles in: each store reads and writes only its own
// project's runs, a store with no project reads every project's, and runs recorded before
// projects become the default project's, until renamed.
import { $, SQL } from "bun";
import { Database } from "bun:sqlite";
import { afterEach, describe, expect, test } from "bun:test";
import { TMP_DIR } from "../../testing/cli.ts";
import { containerRunId } from "../../execution/containerRunId.ts";
import { DEFAULT_PROJECT, migratePostgres, migrateSqlite, migrations } from "./migrations.ts";
import { relationalPostgresStore, relationalSqliteStore, renamePostgresProject } from "./relational/relationalStore.ts";
import { richExecutions, richRuns } from "./relational/samples.ts";
import { type ContainerRunRecord, type ExecutionRecord, type RunDataStore, type RunScores, type Scoring, setupPostgres, storeFileIn } from "./RunDataStore.ts";

const POSTGRES_URL = Bun.env.THUNDERJAR_POSTGRES_URL;

const dirs: string[] = [];
const schemas: string[] = [];
const roles: string[] = [];
afterEach(async () => {
  for (const dir of dirs.splice(0)) await $`rm -rf ${dir}`.quiet();
  if (schemas.length === 0 && roles.length === 0) return;
  const admin = new SQL(POSTGRES_URL!);
  for (const schema of schemas.splice(0)) await admin.unsafe(`DROP SCHEMA IF EXISTS ${schema}, ${schema}_viewer CASCADE`);
  for (const role of roles.splice(0)) await admin.unsafe(`DROP ROLE IF EXISTS ${role}`);
  await admin.close();
});

const sqliteFile = () => {
  const dir = `${TMP_DIR}/data-${crypto.randomUUID()}`;
  dirs.push(dir);
  return storeFileIn(dir);
};

const newSchema = () => {
  const schema = `tj_test_${crypto.randomUUID().replaceAll("-", "")}`;
  schemas.push(schema);
  return schema;
};

/** A URL for a new role that may only select, insert and update the tables of `schema`. */
async function writerUrl(schema: string): Promise<string> {
  const role = `${schema}_writer`;
  roles.push(role);
  const admin = new SQL(POSTGRES_URL!);
  await admin.unsafe(`CREATE ROLE ${role} LOGIN PASSWORD 'writer'`);
  await admin.unsafe(`GRANT USAGE ON SCHEMA ${schema} TO ${role}`);
  await admin.unsafe(`GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA ${schema} TO ${role}`);
  await admin.close();
  const url = new URL(POSTGRES_URL!);
  url.username = role;
  url.password = "writer";
  return url.toString();
}

/** Opens a store of one project, or of every project if none, on one database. */
type Opener = (project?: string) => RunDataStore;

const databases: [string, () => Promise<Opener>][] = [
  [
    "SQLite",
    async () => {
      const file = sqliteFile();
      return (project) => relationalSqliteStore(file, { project });
    },
  ],
  ...(POSTGRES_URL === undefined
    ? []
    : ([
        [
          "Postgres",
          async () => {
            const schema = newSchema();
            await setupPostgres(POSTGRES_URL!, schema);
            const url = await writerUrl(schema);
            return (project) => relationalPostgresStore(url, "test database", { project, schema, retryDelaysMs: [] });
          },
        ],
      ] as [string, () => Promise<Opener>][])),
];

const [SHOP_EXECUTION] = richExecutions as [ExecutionRecord];
const SHOP_RUN = richRuns.plain;
// Another project's execution of a task, harness and measurement with the same names.
const GARDEN_EXECUTION: ExecutionRecord = { ...SHOP_EXECUTION, executionId: "01KGGGGGGGGGGGGGGGGGGGGGGG" };
const GARDEN_RUN: ContainerRunRecord = { ...SHOP_RUN, executionId: GARDEN_EXECUTION.executionId };

/** A scoring of `run`'s first pass under `metricsHash`, with `description` for its task. */
const scoring = (run: ContainerRunRecord, metricsHash: string, description: string): Scoring => {
  const scores: RunScores = {
    containerRunId: containerRunId(run),
    pass: 1,
    metricsHash,
    scoredAt: "2026-12-01T00:00:00.000Z",
    values: [{ measurement: "tests", metric: "passes", metricHash: `${metricsHash}-passes`, outcome: "scored", value: 1 }],
  };
  return {
    task: run.task,
    description,
    measurements: [{ task: run.task, measurement: "tests", measurementHash: "m".repeat(64), instrument: "shell", config: { command: "bun test" } }],
    metrics: [
      { task: run.task, measurement: "tests", metric: "passes", metricHash: `${metricsHash}-passes`, measurementHash: "m".repeat(64), stat: "rate", scoreSource: "<default score>" },
    ],
    runs: [scores],
  };
};

/** Records `execution` and `run` in `store`, and scores the run. */
async function record(store: RunDataStore, execution: ExecutionRecord, run: ContainerRunRecord, metricsHash: string, description: string) {
  await store.recordExecution(execution);
  await store.recordContainerRun(run);
  await store.recordScores(scoring(run, metricsHash, description));
}

for (const [name, open] of databases) {
  describe(`projects on ${name}`, () => {
    test("each project reads only its own executions, runs, scores and comparisons, though their tasks share names", async () => {
      const opener = await open();
      const [shop, garden] = [opener("shop"), opener("garden")];
      await record(shop, SHOP_EXECUTION, SHOP_RUN, "h-shop", "Write isPrime, for the shop.");
      await record(garden, GARDEN_EXECUTION, GARDEN_RUN, "h-garden", "Write isPrime, for the garden.");

      expect(await garden.listExecutions()).toEqual([GARDEN_EXECUTION]);
      expect(await garden.getExecution(SHOP_EXECUTION.executionId)).toBeUndefined();
      expect(await garden.containerRunsOf(SHOP_EXECUTION.executionId)).toEqual([]);
      expect(await garden.scoresOf(SHOP_EXECUTION.executionId)).toEqual([]);
      expect((await garden.executionsPage({ offset: 0, limit: 10 })).total).toBe(1);
      const comparison = await garden.comparisonOf("is-prime");
      expect(comparison.description).toBe("Write isPrime, for the garden.");
      expect(comparison.groups).toEqual([{ metricsHash: "h-garden", latestExecutionId: GARDEN_EXECUTION.executionId, runs: 1 }]);
      expect(comparison.metrics.map((m) => m.metricHash)).toEqual(["h-garden-passes"]);
      expect((await shop.comparisonOf("is-prime")).description).toBe("Write isPrime, for the shop.");
    });

    test("a project can't mark or score another project's runs", async () => {
      const opener = await open();
      const [shop, garden] = [opener("shop"), opener("garden")];
      await shop.recordExecution(SHOP_EXECUTION);
      await shop.recordContainerRun(SHOP_RUN);

      expect(await garden.markPostrunsPurged(SHOP_EXECUTION.executionId, { purgedAt: "2026-12-01T00:00:00.000Z", from: "daemon" })).toEqual([]);
      await garden.recordScores(scoring(SHOP_RUN, "h-garden", "Write isPrime."));

      const [run] = await shop.containerRunsOf(SHOP_EXECUTION.executionId);
      expect(run?.postrunPurge).toBeUndefined();
      expect(await shop.scoresOf(SHOP_EXECUTION.executionId)).toEqual([]);
    });

    test("lists the projects with executions, and reads another project's runs through forProject", async () => {
      const opener = await open();
      const shop = opener("shop");
      expect(await shop.listProjects()).toEqual([]);
      await record(shop, SHOP_EXECUTION, SHOP_RUN, "h-shop", "Write isPrime, for the shop.");
      await record(opener("garden"), GARDEN_EXECUTION, GARDEN_RUN, "h-garden", "Write isPrime, for the garden.");

      expect(await shop.listProjects()).toEqual(["garden", "shop"]);
      const garden = shop.forProject("garden");
      expect(await garden.listExecutions()).toEqual([GARDEN_EXECUTION]);
      expect(await garden.containerRunsOf(GARDEN_EXECUTION.executionId)).toEqual([GARDEN_RUN]);
      expect((await garden.comparisonOf("is-prime")).description).toBe("Write isPrime, for the garden.");
      expect(await shop.listExecutions()).toEqual([SHOP_EXECUTION]);
      expect(await garden.containerRunsOfTask("is-prime")).toEqual([GARDEN_RUN]);
      expect((await garden.scoresOfTask("is-prime")).map((r) => r.metricsHash)).toEqual(["h-garden"]);
      expect((await shop.scoresOfTask("is-prime")).map((r) => r.metricsHash)).toEqual(["h-shop"]);
    });

    test("a store with no project reads every project's executions, and refuses to write", async () => {
      const opener = await open();
      await opener("shop").recordExecution(SHOP_EXECUTION);
      await opener("garden").recordExecution(GARDEN_EXECUTION);
      const everyone = opener();

      expect((await everyone.listExecutions()).map((e) => e.executionId)).toEqual([GARDEN_EXECUTION.executionId, SHOP_EXECUTION.executionId]);
      expect(await everyone.recordExecution(SHOP_EXECUTION).catch((error: Error) => error.message)).toBe(
        "This run data store was opened without a project, so it can only be read.",
      );
    });
  });
}

/** Migrations 1 to 5: the tables as they were before projects. */
const beforeProjects = migrations.filter((m) => m.id < 6);

describe("migration 6 on SQLite", () => {
  test("a file from before projects becomes the project of the store that opens it, even to read", async () => {
    const file = sqliteFile();
    await $`mkdir -p ${file.slice(0, file.lastIndexOf("/"))}`.quiet();
    const old = new Database(file, { create: true });
    migrateSqlite(old, beforeProjects);
    old.run(
      `INSERT INTO executions_v2 (execution_id, test_case, task, status, started_at, shape, permutations, iterations)
       VALUES ('01KAAAAAAAAAAAAAAAAAAAAAAA', 'two-harnesses', 'is-prime', 'running', '2026-11-01T02:00:00.000Z', '[1]', 1, 1)`,
    );
    old.close();

    const [execution] = await relationalSqliteStore(file, { project: "shop" }).listExecutions();
    expect(execution?.executionId).toBe("01KAAAAAAAAAAAAAAAAAAAAAAA");
    expect(new Database(file, { readonly: true }).query("SELECT project FROM executions_v2").all()).toEqual([{ project: "shop" }]);
  });

  test("migrates tables made by migrations 1 to 5, their rows the default project's", () => {
    const db = new Database(":memory:");
    migrateSqlite(db, beforeProjects);
    db.run("INSERT INTO tasks (task, description) VALUES ('is-prime', 'Write isPrime.')");

    expect(migrateSqlite(db).applied.map((m) => m.id)).toEqual([6]);
    expect(db.query("SELECT project, task, description FROM tasks").all()).toEqual([{ project: DEFAULT_PROJECT, task: "is-prime", description: "Write isPrime." }]);
    // Two projects may now have a task of one name.
    db.run("INSERT INTO tasks (project, task) VALUES ('shop', 'is-prime')");
  });

  test("a file migrated by a newer thunderjar is refused", async () => {
    const file = sqliteFile();
    await relationalSqliteStore(file, { project: "shop" }).recordExecution(SHOP_EXECUTION);
    const db = new Database(file);
    db.run("INSERT INTO thunderjar_migrations (id, name) VALUES (999, 'from the future')");
    db.close();

    expect(await relationalSqliteStore(file, { project: "shop" }).listExecutions().catch((error: Error) => error.message)).toStartWith(
      "The run data store is at version 999, migrated by a newer thunderjar",
    );
  });
});

describe.skipIf(!POSTGRES_URL)("migration 6 on Postgres", () => {
  test("runs recorded before projects are the default project's, until db migrate's rename gives them to a project", async () => {
    const schema = newSchema();
    await migratePostgres(POSTGRES_URL!, schema, beforeProjects);
    const admin = new SQL(POSTGRES_URL!);
    await admin.unsafe(`INSERT INTO "${schema}".thunderjar_tasks (task, description) VALUES ('is-prime', 'Write isPrime.')`);
    await admin.close();

    expect((await migratePostgres(POSTGRES_URL!, schema)).applied.map((m) => m.id)).toEqual([6]);
    const url = await writerUrl(schema);
    const store = (project: string) => relationalPostgresStore(url, "test database", { project, schema, retryDelaysMs: [] });
    expect((await store(DEFAULT_PROJECT).comparisonOf("is-prime")).description).toBe("Write isPrime.");

    expect(await renamePostgresProject(POSTGRES_URL!, schema, DEFAULT_PROJECT, "shop")).toEqual({ executions: 0 });
    expect((await store("shop").comparisonOf("is-prime")).description).toBe("Write isPrime.");
    expect((await store(DEFAULT_PROJECT).comparisonOf("is-prime")).description).toBeUndefined();
  });

  test("renaming onto a project that has executions is refused, and changes nothing", async () => {
    const schema = newSchema();
    await setupPostgres(POSTGRES_URL!, schema);
    const store = (project: string) => relationalPostgresStore(POSTGRES_URL!, "test database", { project, schema, retryDelaysMs: [] });
    await store(DEFAULT_PROJECT).recordExecution(SHOP_EXECUTION);
    await store("shop").recordExecution(GARDEN_EXECUTION);

    expect(await renamePostgresProject(POSTGRES_URL!, schema, DEFAULT_PROJECT, "shop").catch((error: Error) => error.message)).toBe(
      `Project "shop" has executions already: it can't take "${DEFAULT_PROJECT}"'s.`,
    );
    expect(await store(DEFAULT_PROJECT).listExecutions()).toEqual([SHOP_EXECUTION]);
  });
});
