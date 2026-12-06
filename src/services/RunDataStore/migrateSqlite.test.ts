// The migration runner against a SQLite file: the same list of migrations Postgres has.
import { $ } from "bun";
import { afterEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { removeTempDirs, tempDir } from "./RunDataStoreTestSupport.ts";
import { LATEST_VERSION, type Migration, migrateSqlite, migrations } from "./migrations.ts";

const notes: Migration = { id: 1, name: "notes", up: async () => {}, sqlite: (db) => db.run("CREATE TABLE notes (id INTEGER PRIMARY KEY)") };
const titles: Migration = { id: 2, name: "note titles", up: async () => {}, sqlite: (db) => db.run("ALTER TABLE notes ADD COLUMN title TEXT") };
const broken: Migration = {
  id: 3,
  name: "broken",
  up: async () => {},
  sqlite: (db) => {
    db.run("ALTER TABLE notes ADD COLUMN body TEXT");
    db.run("SELECT * FROM missing");
  },
};

const columns = (db: Database) => (db.query("SELECT name FROM pragma_table_info('notes')").all() as { name: string }[]).map((c) => c.name);
const recorded = (db: Database) => db.query("SELECT id, name FROM thunderjar_migrations ORDER BY id").all();

describe(migrateSqlite, () => {
  test("applies every migration in order, recording each", () => {
    const db = new Database(":memory:");

    expect(migrateSqlite(db, [notes, titles])).toEqual({ applied: [notes, titles], version: 2 });
    expect(columns(db)).toEqual(["id", "title"]);
    expect(recorded(db)).toEqual([
      { id: 1, name: "notes" },
      { id: 2, name: "note titles" },
    ]);
  });

  test("applies only the migrations it hasn't had; running it again is harmless", () => {
    const db = new Database(":memory:");
    migrateSqlite(db, [notes]);

    expect(migrateSqlite(db, [notes, titles]).applied).toEqual([titles]);
    expect(migrateSqlite(db, [notes, titles])).toEqual({ applied: [], version: 2 });
  });

  test("a migration that fails changes nothing, and leaves the file at the last that worked", () => {
    const db = new Database(":memory:");

    expect(() => migrateSqlite(db, [notes, titles, broken])).toThrow();
    expect(columns(db)).toEqual(["id", "title"]);
    expect(recorded(db)).toHaveLength(2);
  });

  test("every migration has a SQLite step", () => {
    expect(migrations.filter((m) => m.sqlite === undefined).map((m) => m.name)).toEqual([]);
  });

  test("a file written before migrations keeps its rows, and is brought to the latest version", () => {
    const db = new Database(":memory:");
    db.run("CREATE TABLE executions (execution_id TEXT PRIMARY KEY, record TEXT NOT NULL)");
    db.run("INSERT INTO executions VALUES ('01A', '{}')");

    expect(migrateSqlite(db).version).toBe(LATEST_VERSION);
    expect(db.query("SELECT execution_id FROM executions").all()).toEqual([{ execution_id: "01A" }]);
    expect(db.query("SELECT count(*) AS n FROM container_runs").get()).toEqual({ n: 0 });
  });
});

describe("migrateSqlite on one file from two connections", () => {
  afterEach(removeTempDirs);

  test("the second finds the file already migrated", async () => {
    const dir = tempDir();
    await $`mkdir -p ${dir}`.quiet();
    const path = `${dir}/migrate.sqlite`;
    const first = new Database(path, { create: true });
    const second = new Database(path);

    migrateSqlite(first, [notes, titles]);

    expect(migrateSqlite(second, [notes, titles])).toEqual({ applied: [], version: 2 });
  });
});
