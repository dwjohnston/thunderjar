// Migration 4 on Postgres, when THUNDERJAR_POSTGRES_URL names one it may create and drop schemas in:
// it copies the records of a schema at version 3 into the relational tables, and makes the record
// tables read-only.
import { SQL } from "bun";
import { afterEach, describe, expect, test } from "bun:test";
import { DEFAULT_PROJECT, LATEST_VERSION, migratePostgres, migrations } from "../migrations.ts";
import type { ContainerRunRecord } from "../RunDataStore.ts";
import { relationalPostgresStore } from "./relationalStore.ts";
import { richExecutions, richRuns } from "./samples.ts";

const POSTGRES_URL = Bun.env.THUNDERJAR_POSTGRES_URL;
const before4 = migrations.filter((m) => m.id < 4);
const EXECUTION_ID = richExecutions[0]!.executionId;
const byKey = (a: ContainerRunRecord, b: ContainerRunRecord) => a.permutation - b.permutation || a.iteration - b.iteration;

describe.skipIf(!POSTGRES_URL)("migration 4 on Postgres", () => {
  const schemas: string[] = [];
  const admin = () => new SQL(POSTGRES_URL!);
  afterEach(async () => {
    const sql = admin();
    for (const schema of schemas.splice(0)) await sql.unsafe(`DROP SCHEMA IF EXISTS ${schema}, ${schema}_viewer CASCADE`);
    await sql.close();
  });

  /** A schema at version 3, holding `runs` as records, as the record store wrote them. */
  async function schemaHolding(runs: ContainerRunRecord[]): Promise<string> {
    const schema = `tj_test_${crypto.randomUUID().replaceAll("-", "")}`;
    schemas.push(schema);
    await migratePostgres(POSTGRES_URL!, schema, before4);
    const sql = admin();
    for (const record of richExecutions) {
      await sql.unsafe(`INSERT INTO ${schema}.thunderjar_executions (execution_id, record) VALUES ($1, $2::text::jsonb)`, [record.executionId, JSON.stringify(record)]);
    }
    for (const record of runs) {
      await sql.unsafe(`INSERT INTO ${schema}.thunderjar_container_runs (execution_id, permutation, iteration, record) VALUES ($1, $2, $3, $4::text::jsonb)`, [
        record.executionId,
        record.permutation,
        record.iteration,
        JSON.stringify(record),
      ]);
    }
    await sql.close();
    return schema;
  }

  test("copies every record into the relational tables, which give each back as it was", async () => {
    const runs = Object.values(richRuns) as ContainerRunRecord[];
    const schema = await schemaHolding(runs);

    expect((await migratePostgres(POSTGRES_URL!, schema)).applied.map((m) => m.id)).toEqual([4, 5, 6]);

    // Recorded before projects, so the default project's.
    const store = relationalPostgresStore(POSTGRES_URL!, "test db", { project: DEFAULT_PROJECT, schema, retryDelaysMs: [] });
    expect(await store.listExecutions()).toEqual([...richExecutions].reverse());
    expect(await store.containerRunsOf(EXECUTION_ID)).toEqual([...runs].sort(byKey));
  });

  test("a remeasured run's result is its latest pass, and each earlier result a lower one", async () => {
    const schema = await schemaHolding([richRuns.remeasured]);
    await migratePostgres(POSTGRES_URL!, schema);

    const sql = admin();
    const [run] = await sql.unsafe(`SELECT measured_pass FROM ${schema}.thunderjar_container_runs_v2`);
    const passes = await sql.unsafe(`SELECT pass, data, collectors_version FROM ${schema}.thunderjar_measures WHERE measurement = 'tests' ORDER BY pass`);
    await sql.close();
    expect(run).toEqual({ measured_pass: 3 });
    expect([...passes]).toEqual([
      { pass: 1, data: 1, collectors_version: null },
      { pass: 2, data: 2, collectors_version: null },
      { pass: 3, data: (richRuns.remeasured.result.tests!.outcome as { data: unknown }).data, collectors_version: null },
    ]);
  });

  test("a purged run, a run that failed to start, and a run of several turns get their columns and rows", async () => {
    const schema = await schemaHolding([richRuns.purged, richRuns.failedToStart, richRuns.severalTurns]);
    await migratePostgres(POSTGRES_URL!, schema);

    const sql = admin();
    const runs = await sql.unsafe(
      `SELECT iteration, ended, exit_code, purged_at, purged_from, purge_reason, detail->>'failedToStart' AS failed FROM ${schema}.thunderjar_container_runs_v2 ORDER BY permutation, iteration`,
    );
    const turns = await sql.unsafe(
      `SELECT t.turn, t.exit_code, t.harness_result FROM ${schema}.thunderjar_turns t JOIN ${schema}.thunderjar_container_runs_v2 r USING (container_run_id)
       WHERE r.iteration = $1 ORDER BY turn`,
      [richRuns.severalTurns.iteration],
    );
    await sql.close();

    const row = (record: ContainerRunRecord) => runs.find((r: { iteration: number }) => r.iteration === record.iteration);
    expect(row(richRuns.purged)).toMatchObject({ ended: "exited", purged_at: "2026-11-19T09:00:00.000Z", purged_from: "both", purge_reason: "held leaked keys" });
    expect(row(richRuns.failedToStart)).toMatchObject({ ended: "failedToStart", exit_code: null, failed: "no such image", purged_at: null });
    expect([...turns]).toEqual(
      richRuns.severalTurns.turns!.map((turn, index) => ({
        turn: index + 1,
        exit_code: richRuns.severalTurns.execution.turns![index]?.exitCode ?? null,
        harness_result: turn.harnessResult,
      })),
    );
  });

  test("an empty schema is migrated with nothing to copy", async () => {
    const schema = await schemaHolding([]);

    expect((await migratePostgres(POSTGRES_URL!, schema)).version).toBe(LATEST_VERSION);
  });

  test("two runs of one execution with one container run ID stop the migration, which copies nothing", async () => {
    const twin = { ...richRuns.plain, permutation: 2 };
    const schema = await schemaHolding([richRuns.plain, twin]);

    expect(await migratePostgres(POSTGRES_URL!, schema).catch((error: Error) => error.message)).toContain("have one ID");

    const sql = admin();
    const [{ version }] = await sql.unsafe(`SELECT max(id)::int AS version FROM ${schema}.thunderjar_migrations`);
    const [{ copied }] = await sql.unsafe(`SELECT count(*)::int AS copied FROM ${schema}.thunderjar_executions_v2`);
    await sql.close();
    expect({ version, copied }).toEqual({ version: 3, copied: 0 });
  });

  test("a role that read the viewer schema's views before keeps reading every view after, with no grant by hand", async () => {
    const schema = await schemaHolding([richRuns.plain]);
    const reader = `${schema}_reader`;
    const sql = admin();
    try {
      await sql.unsafe(`CREATE ROLE ${reader}`);
      await sql.unsafe(`GRANT USAGE ON SCHEMA ${schema}_viewer TO ${reader}`);
      await sql.unsafe(`GRANT SELECT ON ALL TABLES IN SCHEMA ${schema}_viewer TO ${reader}`);
      await migratePostgres(POSTGRES_URL!, schema);

      const readable = async (view: string) =>
        sql.begin(async (tx) => {
          await tx.unsafe(`SET LOCAL ROLE ${reader}`);
          return tx.unsafe(`SELECT count(*)::int AS n FROM ${schema}_viewer.${view}`).then(() => "read", (error: Error) => error.message);
        });
      const views = [
        "executions",
        "execution_summaries",
        "container_runs",
        "permutations",
        "permutation_parameters",
        "turns",
        "token_costs",
        "measures",
        "tasks",
        "harnesses",
        "metric_groups",
        "group_metrics",
        "metric_values",
      ];
      expect(await Promise.all(views.map(readable))).toEqual(views.map(() => "read"));
    } finally {
      await sql.unsafe(`DROP SCHEMA IF EXISTS ${schema}, ${schema}_viewer CASCADE`);
      await sql.unsafe(`DROP ROLE IF EXISTS ${reader}`);
      await sql.close();
    }
  });

  test("the record tables can no longer be written to, by anyone", async () => {
    const schema = await schemaHolding([richRuns.plain]);
    await migratePostgres(POSTGRES_URL!, schema);

    const sql = admin();
    const attempt = (statement: string) => sql.unsafe(statement).then(() => "written", (error: Error) => error.message);
    expect(await attempt(`INSERT INTO ${schema}.thunderjar_executions (execution_id, record) VALUES ('x', '{}')`)).toContain("read-only");
    expect(await attempt(`UPDATE ${schema}.thunderjar_container_runs SET record = '{}'`)).toContain("read-only");
    expect(await attempt(`DELETE FROM ${schema}.thunderjar_container_runs`)).toContain("read-only");
    expect(await attempt(`TRUNCATE ${schema}.thunderjar_executions`)).toContain("read-only");
    await sql.close();
  });
});
