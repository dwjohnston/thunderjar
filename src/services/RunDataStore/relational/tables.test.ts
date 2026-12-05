// Migration 3 creates every relational table, with its keys and indexes, in SQLite and in
// Postgres (when THUNDERJAR_POSTGRES_URL names one it may create and drop schemas in), beside the
// record tables, which keep their rows.
import { SQL } from "bun";
import { Database } from "bun:sqlite";
import { afterEach, describe, expect, test } from "bun:test";
import { migratePostgres, migrateSqlite, migrations } from "../migrations.ts";
import { createStatements, TABLES, tasks } from "./tables.ts";

const POSTGRES_URL = Bun.env.THUNDERJAR_POSTGRES_URL;
const before3 = migrations.filter((m) => m.id < 3);
const NAMES = TABLES.map((t) => t.name).sort();

describe(createStatements, () => {
  test("a table's statement names its columns, types and keys in each dialect", () => {
    expect(createStatements(tasks, "sqlite")).toEqual(["CREATE TABLE tasks (task TEXT NOT NULL, description TEXT, PRIMARY KEY (task))"]);
    expect(createStatements(tasks, "postgres", '"s"')).toEqual(['CREATE TABLE "s".thunderjar_tasks (task TEXT NOT NULL, description TEXT, PRIMARY KEY (task))']);
  });
});

describe("migration 3 on SQLite", () => {
  test("adds the relational tables to a file at version 2, keeping its records", () => {
    const db = new Database(":memory:");
    migrateSqlite(db, before3);
    db.run("INSERT INTO executions VALUES ('01A', '{}')");

    expect(migrateSqlite(db).applied.map((m) => m.id)).toEqual([3]);
    const tables = (db.query("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((t) => t.name);
    expect(NAMES.filter((name) => !tables.includes(name))).toEqual([]);
    expect(db.query("SELECT execution_id FROM executions").all()).toEqual([{ execution_id: "01A" }]);
  });

  test("a container run's execution, permutation and iteration are unique together", () => {
    const db = new Database(":memory:");
    migrateSqlite(db);
    const insert = (id: string) =>
      db.run(
        `INSERT INTO container_runs_v2 (container_run_id, execution_id, permutation, iteration, test_case, task, ran_at, started_at, finished_at, ended, postrun_image, detail)
         VALUES (?, '01A', 1, 1, 't', 't', 'now', 1, 2, 'exited', 'img', '{}')`,
        [id],
      );
    insert("a");

    expect(() => insert("b")).toThrow(/UNIQUE/);
  });
});

describe.skipIf(!POSTGRES_URL)("migration 3 on Postgres", () => {
  const schemas: string[] = [];
  afterEach(async () => {
    const sql = new SQL(POSTGRES_URL!);
    for (const schema of schemas.splice(0)) await sql.unsafe(`DROP SCHEMA IF EXISTS ${schema}, ${schema}_viewer CASCADE`);
    await sql.close();
  });

  test("adds the relational tables, prefixed, and their indexes, to a schema at version 2", async () => {
    const schema = `tj_test_${crypto.randomUUID().replaceAll("-", "")}`;
    schemas.push(schema);
    await migratePostgres(POSTGRES_URL!, schema, before3);

    expect((await migratePostgres(POSTGRES_URL!, schema)).applied.map((m) => m.id)).toEqual([3]);
    const sql = new SQL(POSTGRES_URL!);
    const tables = (await sql`SELECT table_name FROM information_schema.tables WHERE table_schema = ${schema}`).map((t: { table_name: string }) => t.table_name);
    const [{ indexes }] = await sql`SELECT count(*)::int AS indexes FROM pg_indexes WHERE schemaname = ${schema} AND indexname LIKE 'thunderjar\\_%' AND indexname NOT LIKE '%\\_pkey' AND indexname NOT LIKE '%\\_key'`;
    await sql.close();
    expect(NAMES.filter((name) => !tables.includes(`thunderjar_${name}`))).toEqual([]);
    expect(indexes).toBe(TABLES.flatMap((t) => t.indexes ?? []).length);
  });
});
