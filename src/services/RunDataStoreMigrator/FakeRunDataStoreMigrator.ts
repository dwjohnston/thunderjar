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

import type { AppliedMigration, MigrationResult, RunDataStoreMigrator } from "./RunDataStoreMigrator.ts";

/**
 * A RunDataStoreMigrator with no database: it keeps the version of each schema it has migrated,
 * by URL, and applies whichever of its `migrations` a schema hasn't had.
 */
export class FakeRunDataStoreMigrator implements RunDataStoreMigrator {
  /** Each call, in order. */
  readonly calls: { url: string; schema: string }[] = [];
  private readonly versions = new Map<string, number>();
  private failure: Error | undefined;

  /** `migrations` are the ones a new schema is given, in order. Two by default. */
  constructor(
    readonly migrations: AppliedMigration[] = [
      { id: 1, name: "first tables" },
      { id: 2, name: "second tables" },
    ],
  ) {}

  /** Makes the next call reject with `error`, as a database that can't be reached does. */
  failNext(error: Error): this {
    this.failure = error;
    return this;
  }

  /** The version of `schema` in the database at `url`: 0 if it was never migrated. */
  versionOf(url: string, schema: string): number {
    return this.versions.get(`${url} ${schema}`) ?? 0;
  }

  async migratePostgres(url: string, schema: string): Promise<MigrationResult> {
    this.calls.push({ url, schema });
    const error = this.failure;
    this.failure = undefined;
    if (error !== undefined) throw error;
    const before = this.versionOf(url, schema);
    const applied = this.migrations.filter(({ id }) => id > before);
    const version = this.migrations.at(-1)?.id ?? 0;
    this.versions.set(`${url} ${schema}`, version);
    return { applied, version };
  }
}
