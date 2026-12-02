// The migration runner, against a real Postgres: only with THUNDERJAR_POSTGRES_URL set to one it may
// create and drop schemas in. Each test gets its own schema.
import { afterEach, describe, expect, test } from "bun:test";
import { SQL } from "bun";
import { type Migration, migratePostgres } from "./migrations.ts";

const POSTGRES_URL = Bun.env.THUNDERJAR_POSTGRES_URL;

const notes: Migration = { id: 1, name: "notes", up: async (tx, s) => void (await tx.unsafe(`CREATE TABLE ${s}.notes (id INT PRIMARY KEY)`)) };
const titles: Migration = { id: 2, name: "note titles", up: async (tx, s) => void (await tx.unsafe(`ALTER TABLE ${s}.notes ADD COLUMN title TEXT`)) };
const broken: Migration = {
  id: 3,
  name: "broken",
  up: async (tx, s) => {
    await tx.unsafe(`ALTER TABLE ${s}.notes ADD COLUMN body TEXT`);
    await tx.unsafe(`SELECT * FROM ${s}.missing`);
  },
};

describe.skipIf(!POSTGRES_URL)(migratePostgres, () => {
  const schemas: string[] = [];
  const freshSchema = () => {
    const schema = `tj_test_${crypto.randomUUID().replaceAll("-", "")}`;
    schemas.push(schema);
    return schema;
  };
  const query = async <T>(run: (sql: SQL) => Promise<T>) => {
    const sql = new SQL(POSTGRES_URL!);
    try {
      return await run(sql);
    } finally {
      await sql.close();
    }
  };
  const columns = (schema: string) =>
    query(async (sql) =>
      (await sql`SELECT column_name FROM information_schema.columns WHERE table_schema = ${schema} AND table_name = 'notes' ORDER BY ordinal_position`).map(
        (row: { column_name: string }) => row.column_name,
      ),
    );

  afterEach(async () => {
    await query(async (sql) => {
      for (const schema of schemas.splice(0)) await sql.unsafe(`DROP SCHEMA IF EXISTS ${schema}, ${schema}_viewer CASCADE`);
    });
  });

  test("creates the schema and applies every migration in order, recording each", async () => {
    const schema = freshSchema();

    const result = await migratePostgres(POSTGRES_URL!, schema, [notes, titles]);

    expect({ applied: result.applied.map((m) => m.name), version: result.version }).toEqual({ applied: ["notes", "note titles"], version: 2 });
    expect(await columns(schema)).toEqual(["id", "title"]);
    const recorded = await query((sql) => sql.unsafe(`SELECT id, name FROM "${schema}".thunderjar_migrations ORDER BY id`));
    expect([...recorded]).toEqual([
      { id: 1, name: "notes" },
      { id: 2, name: "note titles" },
    ]);
  });

  test("applies only the migrations a database hasn't had", async () => {
    const schema = freshSchema();
    await migratePostgres(POSTGRES_URL!, schema, [notes]);

    const again = await migratePostgres(POSTGRES_URL!, schema, [notes, titles]);
    const unchanged = await migratePostgres(POSTGRES_URL!, schema, [notes, titles]);

    expect(again.applied.map((m) => m.name)).toEqual(["note titles"]);
    expect(unchanged).toEqual({ applied: [], version: 2 });
  });

  test("a migration that fails is rolled back, leaving the database at the last one that worked", async () => {
    const schema = freshSchema();

    const error = await migratePostgres(POSTGRES_URL!, schema, [notes, titles, broken]).catch((e: Error) => e.message);

    expect(error).toContain("missing");
    expect(await columns(schema)).toEqual(["id", "title"]);
    expect(await migratePostgres(POSTGRES_URL!, schema, [notes, titles])).toEqual({ applied: [], version: 2 });
  });

  test("two runs at once apply each migration once", async () => {
    const schema = freshSchema();

    const results = await Promise.all([migratePostgres(POSTGRES_URL!, schema, [notes, titles]), migratePostgres(POSTGRES_URL!, schema, [notes, titles])]);

    expect(results.flatMap((r) => r.applied.map((m) => m.name)).sort()).toEqual(["note titles", "notes"]);
    expect(results.map((r) => r.version)).toEqual([2, 2]);
  });
});
