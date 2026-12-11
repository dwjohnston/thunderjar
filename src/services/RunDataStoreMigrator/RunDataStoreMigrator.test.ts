/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Session Id: session_01LCLeLhW7p3Zf3iMZbeL7t9
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

// The real migrator. The tests of a database that can be reached run only with
// THUNDERJAR_POSTGRES_URL set to a Postgres they may create and drop schemas in.
import { afterEach, describe, expect, test } from "bun:test";
import { SQL } from "bun";
import { LATEST_VERSION, migrations } from "../RunDataStore/migrations.ts";
import { TABLES } from "../RunDataStore/relational/tables.ts";
import { createRunDataStoreMigratorService } from "./RunDataStoreMigrator.ts";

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

test("a database that can't be reached rejects", async () => {
  const migrator = createRunDataStoreMigratorService();

  await expect(migrator.migratePostgres("postgres://user:secret@127.0.0.1:1/none", "example")).rejects.toThrow();
});

describe.skipIf(!POSTGRES_URL)("migratePostgres, on a Postgres database", () => {
  test("creates the schema and the store's tables, and says what it applied, by id and name alone", async () => {
    const schema = freshSchema();

    const result = await createRunDataStoreMigratorService().migratePostgres(POSTGRES_URL!, schema);

    expect(result).toEqual({ applied: migrations.map(({ id, name }) => ({ id, name })), version: LATEST_VERSION });
    const admin = new SQL(POSTGRES_URL!);
    const tables = await admin`SELECT table_name FROM information_schema.tables WHERE table_schema = ${schema} ORDER BY 1`;
    await admin.close();
    expect(tables.map((row: { table_name: string }) => row.table_name).sort()).toEqual(
      ["container_runs", "execution_summaries", "executions", "migrations", ...TABLES.map((t) => t.name)].map((t) => `thunderjar_${t}`).sort(),
    );
  });

  test("run again, applies nothing", async () => {
    const schema = freshSchema();
    const migrator = createRunDataStoreMigratorService();
    await migrator.migratePostgres(POSTGRES_URL!, schema);

    expect(await migrator.migratePostgres(POSTGRES_URL!, schema)).toEqual({ applied: [], version: LATEST_VERSION });
  });
});
