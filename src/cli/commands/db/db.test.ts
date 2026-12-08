// `thunderjar db migrate`, and its alias `db setup`, through the CLI. The Postgres tests run only
// with THUNDERJAR_POSTGRES_URL set to a Postgres they may create and drop schemas in.
import { afterEach, describe, expect, test } from "bun:test";
import { SQL } from "bun";
import { copyScenarioProject, thunderjar } from "../../../testing/cli.ts";
import { usePostgres } from "../run/runTestSupport.ts";
import { TABLES } from "../../../services/RunDataStore/relational/tables.ts";
import { migratePostgres, migrations } from "../../../services/RunDataStore/migrations.ts";

const POSTGRES_URL = Bun.env.THUNDERJAR_POSTGRES_URL;
const schemas: string[] = [];

/** A schema name, not yet created, dropped after the test. */
const freshSchema = () => {
  const schema = `tj_test_${crypto.randomUUID().replaceAll("-", "")}`;
  schemas.push(schema);
  return schema;
};

afterEach(async () => {
  if (!POSTGRES_URL) return;
  const admin = new SQL(POSTGRES_URL);
  for (const schema of schemas.splice(0)) await admin.unsafe(`DROP SCHEMA IF EXISTS ${schema}, ${schema}_viewer CASCADE`);
  await admin.close();
});

test("db migrate with a sqliteStore has nothing to migrate: it creates its own tables", async () => {
  await using copy = await copyScenarioProject("0202");

  expect(await thunderjar(copy.dir, ["db", "migrate"])).toEqual({
    stdout: "The run data store is a SQLite file, which creates its own tables: there's nothing to migrate.\n",
    stderr: "",
    exitCode: 0,
  });
});

test("db migrate with a postgresStore whose admin URL is unset says what to set, and changes nothing", async () => {
  await using copy = await copyScenarioProject("0202");
  await usePostgres(copy.dir);

  expect(await thunderjar(copy.dir, ["db", "migrate"], { env: { THUNDERJAR_DB_URL_ADMIN: "" } })).toEqual({
    stdout: "",
    stderr:
      "Error: db migrate updates the run data store's tables with the URL in THUNDERJAR_DB_URL_ADMIN, which is not set.\nExport it with a URL that may create a schema and tables, e.g. the database owner's.\n",
    exitCode: 1,
  });
});

test("db migrate with an admin URL that can't be reached says so, without the URL", async () => {
  await using copy = await copyScenarioProject("0202");
  await usePostgres(copy.dir);

  const { stdout, stderr, exitCode } = await thunderjar(copy.dir, ["db", "migrate"], { env: { THUNDERJAR_DB_URL_ADMIN: "postgres://user:secret@127.0.0.1:1/none" } });

  expect(stdout).toBe("");
  expect(stderr).toMatch(/^Error: Couldn't migrate the run data store's tables in the \S+ schema of Postgres at \$THUNDERJAR_DB_URL_ADMIN: .+\n$/);
  expect(stderr).not.toContain("secret");
  expect(exitCode).toBe(1);
});

describe.skipIf(!POSTGRES_URL)("db migrate with a postgresStore", () => {
  test("creates the schema and the store's tables with the admin URL, saying what it applied", async () => {
    await using copy = await copyScenarioProject("0202");
    const schema = freshSchema();
    await usePostgres(copy.dir, schema);

    const result = await thunderjar(copy.dir, ["db", "migrate"], { env: { THUNDERJAR_DB_URL_ADMIN: POSTGRES_URL! } });

    expect(result).toEqual({
      stdout: `Applied 1: executions and container runs tables\nApplied 2: execution summaries table, and read-only views in the viewer schema\nApplied 3: relational tables, beside the record tables\nApplied 4: records copied into the relational tables, record tables made read-only, viewer views rebuilt over the new tables\nApplied 5: viewer views of tasks, harnesses, metric groups, their metrics, and metric values\nApplied 6: projects: a project column, "default" for runs recorded before it\n✅ The run data store's tables in the ${schema} schema of Postgres at $THUNDERJAR_DB_URL_ADMIN are at version 6.\n`,
      stderr: "",
      exitCode: 0,
    });
    const admin = new SQL(POSTGRES_URL!);
    const tables = await admin`SELECT table_name FROM information_schema.tables WHERE table_schema = ${schema} ORDER BY 1`;
    await admin.close();
    expect(tables.map((row: { table_name: string }) => row.table_name).sort()).toEqual(
      ["container_runs", "execution_summaries", "executions", "migrations", ...TABLES.map((t) => t.name)].map((t) => `thunderjar_${t}`).sort(),
    );
  });

  test("run again, says the tables are up to date", async () => {
    await using copy = await copyScenarioProject("0202");
    const schema = freshSchema();
    await usePostgres(copy.dir, schema);
    const env = { THUNDERJAR_DB_URL_ADMIN: POSTGRES_URL! };
    await thunderjar(copy.dir, ["db", "migrate"], { env });

    expect(await thunderjar(copy.dir, ["db", "migrate"], { env })).toEqual({
      stdout: `✅ The run data store's tables in the ${schema} schema of Postgres at $THUNDERJAR_DB_URL_ADMIN are up to date, at version 6.\n`,
      stderr: "",
      exitCode: 0,
    });
  });

  test("db setup is another name for it", async () => {
    await using copy = await copyScenarioProject("0202");
    const schema = freshSchema();
    await usePostgres(copy.dir, schema);

    const { stdout, exitCode } = await thunderjar(copy.dir, ["db", "setup"], { env: { THUNDERJAR_DB_URL_ADMIN: POSTGRES_URL! } });

    expect({ stdout, exitCode }).toEqual({
      stdout: `Applied 1: executions and container runs tables\nApplied 2: execution summaries table, and read-only views in the viewer schema\nApplied 3: relational tables, beside the record tables\nApplied 4: records copied into the relational tables, record tables made read-only, viewer views rebuilt over the new tables\nApplied 5: viewer views of tasks, harnesses, metric groups, their metrics, and metric values\nApplied 6: projects: a project column, "default" for runs recorded before it\n✅ The run data store's tables in the ${schema} schema of Postgres at $THUNDERJAR_DB_URL_ADMIN are at version 6.\n`,
      exitCode: 0,
    });
  });

  test("--rename-project gives the runs recorded before projects to the config's project", async () => {
    await using copy = await copyScenarioProject("0202");
    const schema = freshSchema();
    await usePostgres(copy.dir, schema);
    const admin = new SQL(POSTGRES_URL!);
    await migratePostgres(POSTGRES_URL!, schema, migrations.filter((m) => m.id < 6));
    await admin.unsafe(
      `INSERT INTO ${schema}.thunderjar_executions_v2 (execution_id, test_case, task, status, started_at, shape, permutations, iterations)
       VALUES ('01KAAAAAAAAAAAAAAAAAAAAAAA', 'two-harnesses', 'is-prime', 'running', '2026-11-01T02:00:00.000Z', '[1]', 1, 1)`,
    );

    const { stdout, exitCode } = await thunderjar(copy.dir, ["db", "migrate", "--rename-project", "default=fixture-0202"], { env: { THUNDERJAR_DB_URL_ADMIN: POSTGRES_URL! } });

    const projects = await admin.unsafe(`SELECT project FROM ${schema}.thunderjar_executions_v2`);
    await admin.close();
    expect({ stdout, exitCode }).toEqual({
      stdout: `Applied 6: projects: a project column, "default" for runs recorded before it\n✅ The run data store's tables in the ${schema} schema of Postgres at $THUNDERJAR_DB_URL_ADMIN are at version 6.\n✅ Project default's 1 execution is now fixture-0202's.\n`,
      exitCode: 0,
    });
    expect([...projects]).toEqual([{ project: "fixture-0202" }]);
  });

  test("--rename-project needs <from>=<to>", async () => {
    await using copy = await copyScenarioProject("0202");
    await usePostgres(copy.dir, freshSchema());

    expect(await thunderjar(copy.dir, ["db", "migrate", "--rename-project", "fixture-0202"], { env: { THUNDERJAR_DB_URL_ADMIN: POSTGRES_URL! } })).toEqual({
      stdout: "",
      stderr: 'Error: --rename-project takes <from>=<to>, e.g. default=widgets, got "fixture-0202".\n',
      exitCode: 1,
    });
  });
});
