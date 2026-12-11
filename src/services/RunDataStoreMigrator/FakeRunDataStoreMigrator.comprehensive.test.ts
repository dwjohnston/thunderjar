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

import { describe, expect, test } from "bun:test";
import { FakeRunDataStoreMigrator } from "./FakeRunDataStoreMigrator.ts";

const URL = "postgres://owner@db.example/app";

describe(FakeRunDataStoreMigrator, () => {
  test("a new schema is given every migration, and is then at the last one's version", async () => {
    const migrator = new FakeRunDataStoreMigrator([
      { id: 1, name: "a table" },
      { id: 2, name: "another table" },
    ]);

    expect(await migrator.migratePostgres(URL, "example")).toEqual({
      applied: [
        { id: 1, name: "a table" },
        { id: 2, name: "another table" },
      ],
      version: 2,
    });
    expect(migrator.versionOf(URL, "example")).toBe(2);
  });

  test("migrated again, a schema is given nothing", async () => {
    const migrator = new FakeRunDataStoreMigrator();
    await migrator.migratePostgres(URL, "example");

    expect(await migrator.migratePostgres(URL, "example")).toEqual({ applied: [], version: 2 });
  });

  test("each schema has its own version", async () => {
    const migrator = new FakeRunDataStoreMigrator();
    await migrator.migratePostgres(URL, "example");

    expect(migrator.versionOf(URL, "other")).toBe(0);
    expect((await migrator.migratePostgres(URL, "other")).applied).toHaveLength(2);
  });

  test("failNext makes one call reject, having changed nothing", async () => {
    const migrator = new FakeRunDataStoreMigrator().failNext(new Error("connection refused"));

    await expect(migrator.migratePostgres(URL, "example")).rejects.toThrow("connection refused");
    expect(migrator.versionOf(URL, "example")).toBe(0);
    expect((await migrator.migratePostgres(URL, "example")).version).toBe(2);
    expect(migrator.calls).toEqual([
      { url: URL, schema: "example" },
      { url: URL, schema: "example" },
    ]);
  });
});
