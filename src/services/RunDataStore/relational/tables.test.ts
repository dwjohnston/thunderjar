// Migration 3 creates every relational table, with its keys and indexes, in SQLite and in
// Postgres (when THUNDERJAR_POSTGRES_URL names one it may create and drop schemas in), beside the
// record tables, which keep their rows.
import { SQL } from "bun";
import { Database } from "bun:sqlite";
import { afterEach, describe, expect, test } from "bun:test";
import { migratePostgres, migrateSqlite, migrations } from "../migrations.ts";
import { AT_MIGRATION_3, createStatements, TABLES, tasks } from "./tables.ts";

const POSTGRES_URL = Bun.env.THUNDERJAR_POSTGRES_URL;
const before3 = migrations.filter((m) => m.id < 3);
const NAMES = TABLES.map((t) => t.name).sort();

describe(createStatements, () => {
  test("a table's statement names its columns, types and keys in each dialect", () => {
    expect(createStatements(tasks, "sqlite")).toEqual(["CREATE TABLE tasks (project TEXT NOT NULL, task TEXT NOT NULL, description TEXT, PRIMARY KEY (project, task))"]);
    expect(createStatements(tasks, "postgres", '"s"')).toEqual([
      'CREATE TABLE "s".thunderjar_tasks (project TEXT NOT NULL, task TEXT NOT NULL, description TEXT, PRIMARY KEY (project, task))',
    ]);
  });
});

describe("migration 3", () => {
  // Migration 3 builds its statements from AT_MIGRATION_3. Once released it must never change, so a
  // change to a table needs a new migration, and the table's old shape kept in AT_MIGRATION_3.
  test("creates what it created when it was written", () => {
    const all = AT_MIGRATION_3.all.flatMap((t) => [...createStatements(t, "sqlite"), ...createStatements(t, "postgres", '"s"')]).join("\n");

    expect(new Bun.CryptoHasher("sha256").update(all).digest("hex")).toBe("a9df095b0dd93f960fd052da7d81dfd0a9b1d4519df2e07cc74efcdd3ff311c6");
  });
});

describe("migration 3 on SQLite", () => {
  test("adds the relational tables to a file at version 2, keeping its records", () => {
    const db = new Database(":memory:");
    migrateSqlite(db, before3);
    db.run("INSERT INTO executions VALUES ('01A', '{}')");

    expect(migrateSqlite(db, migrations.filter((m) => m.id <= 3)).applied.map((m) => m.id)).toEqual([3]);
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

    expect((await migratePostgres(POSTGRES_URL!, schema, migrations.filter((m) => m.id <= 3))).applied.map((m) => m.id)).toEqual([3]);
    const sql = new SQL(POSTGRES_URL!);
    const tables = (await sql`SELECT table_name FROM information_schema.tables WHERE table_schema = ${schema}`).map((t: { table_name: string }) => t.table_name);
    const [{ indexes }] = await sql`SELECT count(*)::int AS indexes FROM pg_indexes WHERE schemaname = ${schema} AND indexname LIKE 'thunderjar\\_%' AND indexname NOT LIKE '%\\_pkey' AND indexname NOT LIKE '%\\_key'`;
    await sql.close();
    expect(NAMES.filter((name) => !tables.includes(`thunderjar_${name}`))).toEqual([]);
    expect(indexes).toBe(AT_MIGRATION_3.all.flatMap((t) => t.indexes ?? []).length);
  });

  test("as the shared database is set up, the writer may select, insert and update the new tables, by the schema owner's default privileges", async () => {
    const schema = `tj_test_${crypto.randomUUID().replaceAll("-", "")}`;
    schemas.push(schema);
    const [owner, writer] = [`${schema}_owner`, `${schema}_writer`];
    const admin = new SQL(POSTGRES_URL!);
    await admin.unsafe(`CREATE ROLE ${owner}`);
    await admin.unsafe(`CREATE ROLE ${writer} LOGIN PASSWORD 'writer'`);
    await admin.unsafe(`CREATE SCHEMA ${schema} AUTHORIZATION ${owner}`);
    await admin.unsafe(`GRANT USAGE ON SCHEMA ${schema} TO ${writer}`);
    await admin.unsafe(`ALTER DEFAULT PRIVILEGES FOR ROLE ${owner} IN SCHEMA ${schema} GRANT SELECT, INSERT, UPDATE ON TABLES TO ${writer}`);
    try {
      await migratePostgres(POSTGRES_URL!, schema, before3);
      await migratePostgres(POSTGRES_URL!, schema);
      const url = new URL(POSTGRES_URL!);
      url.username = writer;
      url.password = "writer";
      const asWriter = new SQL(url.toString());
      await asWriter.unsafe(`INSERT INTO ${schema}.thunderjar_tasks (project, task) VALUES ('shop', 't')`);
      await asWriter.unsafe(`UPDATE ${schema}.thunderjar_tasks SET description = 'd'`);
      const rows = await asWriter.unsafe(`SELECT task, description FROM ${schema}.thunderjar_tasks`);
      await asWriter.close();

      expect([...rows]).toEqual([{ task: "t", description: "d" }]);
    } finally {
      await admin.unsafe(`DROP SCHEMA IF EXISTS ${schema}, ${schema}_viewer CASCADE`);
      await admin.unsafe(`DROP OWNED BY ${owner}, ${writer}`);
      await admin.unsafe(`DROP ROLE ${writer}`);
      await admin.unsafe(`DROP ROLE ${owner}`);
      await admin.close();
    }
  });
});
