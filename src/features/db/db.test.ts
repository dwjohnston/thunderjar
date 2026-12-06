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

// `db migrate`, on a project held in memory, with a migrator that has no database.
import { describe, expect, test } from "bun:test";
import { ConfigError } from "../../domain/config/problems.ts";
import { declareConfig, postgresStore, sqliteStore } from "../../export/declarations.ts";
import { FakeDisplayer } from "../../services/Displayer/FakeDisplayer.ts";
import { FakeEnv } from "../../services/Env/FakeEnv.ts";
import { FakeRunDataStoreMigrator } from "../../services/RunDataStoreMigrator/FakeRunDataStoreMigrator.ts";
import { fakeProject, smallProject } from "../../testing/fakeProject.ts";
import { migrate } from "./db.ts";

const ADMIN_URL = "postgres://owner:secret@db.example/app";

/** A project whose run data store is `runDataStore`, and what `migrate` is given, with `variables` set. */
function deps(runDataStore: ReturnType<typeof postgresStore> | ReturnType<typeof sqliteStore>, variables: Record<string, string> = {}) {
  return {
    ...fakeProject({ ...smallProject(), config: declareConfig({ imageStore: null, runDataStore }) }),
    env: FakeEnv({ cwd: "/project", variables }),
    displayer: new FakeDisplayer(),
    runDataStoreMigrator: new FakeRunDataStoreMigrator([
      { id: 1, name: "a table" },
      { id: 2, name: "another table" },
    ]),
  };
}

const POSTGRES = postgresStore({ urlEnv: "THUNDERJAR_DB_URL" });

describe("db migrate", () => {
  test("with a sqliteStore has nothing to migrate: it creates its own tables", async () => {
    const d = deps(sqliteStore({ path: "./.thunderjar/.data/runs.sqlite" }), { THUNDERJAR_DB_URL_ADMIN: ADMIN_URL });

    expect(await migrate(d)).toBe(0);

    expect(d.displayer.printed).toEqual(["The run data store is a SQLite file, which creates its own tables: there's nothing to migrate."]);
    expect(d.runDataStoreMigrator.calls).toEqual([]);
  });

  test.each<Record<string, string>>([{}, { THUNDERJAR_DB_URL_ADMIN: "" }])("with a postgresStore whose admin URL is unset says what to set, and changes nothing: %j", async (variables) => {
    const d = deps(POSTGRES, { THUNDERJAR_DB_URL: "postgres://writer@db.example/app", ...variables });

    const error = await migrate(d).catch((caught) => caught);

    expect(error).toBeInstanceOf(ConfigError);
    expect((error as ConfigError).problems).toEqual([
      "db migrate updates the run data store's tables with the URL in THUNDERJAR_DB_URL_ADMIN, which is not set.\nExport it with a URL that may create a schema and tables, e.g. the database owner's.",
    ]);
    expect(d.displayer.printed).toEqual([]);
    expect(d.runDataStoreMigrator.calls).toEqual([]);
  });

  test("creates the tables with the admin URL, in the default schema, saying what it applied", async () => {
    const d = deps(POSTGRES, { THUNDERJAR_DB_URL_ADMIN: ADMIN_URL });

    expect(await migrate(d)).toBe(0);

    expect(d.runDataStoreMigrator.calls).toEqual([{ url: ADMIN_URL, schema: "thunderjar" }]);
    expect(d.displayer.printed).toEqual([
      "Applied 1: a table",
      "Applied 2: another table",
      "✅ The run data store's tables in the thunderjar schema of Postgres at $THUNDERJAR_DB_URL_ADMIN are at version 2.",
    ]);
  });

  test("run again, says the tables are up to date", async () => {
    const d = deps(POSTGRES, { THUNDERJAR_DB_URL_ADMIN: ADMIN_URL });
    await migrate(d);
    const again = { ...d, displayer: new FakeDisplayer() };

    expect(await migrate(again)).toBe(0);

    expect(again.displayer.printed).toEqual(["✅ The run data store's tables in the thunderjar schema of Postgres at $THUNDERJAR_DB_URL_ADMIN are up to date, at version 2."]);
  });

  test("uses the store's own schema and admin variable, when it names them", async () => {
    const d = deps(postgresStore({ urlEnv: "THUNDERJAR_DB_URL", schema: "evals", adminUrlEnv: "EVALS_OWNER_URL" }), { EVALS_OWNER_URL: ADMIN_URL });

    expect(await migrate(d)).toBe(0);

    expect(d.runDataStoreMigrator.calls).toEqual([{ url: ADMIN_URL, schema: "evals" }]);
    expect(d.displayer.printed.at(-1)).toBe("✅ The run data store's tables in the evals schema of Postgres at $EVALS_OWNER_URL are at version 2.");
  });

  test("a database that can't be reached says so, with the first line of why, and without the URL", async () => {
    const d = deps(POSTGRES, { THUNDERJAR_DB_URL_ADMIN: ADMIN_URL });
    d.runDataStoreMigrator.failNext(new Error(`Failed to connect to ${ADMIN_URL}\n    at connect`));

    const error = await migrate(d).catch((caught) => caught);

    expect(error).toBeInstanceOf(ConfigError);
    expect((error as ConfigError).problems).toEqual([
      "Couldn't migrate the run data store's tables in the thunderjar schema of Postgres at $THUNDERJAR_DB_URL_ADMIN: Failed to connect to $THUNDERJAR_DB_URL_ADMIN",
    ]);
    expect(d.displayer.printed).toEqual([]);
  });
});
