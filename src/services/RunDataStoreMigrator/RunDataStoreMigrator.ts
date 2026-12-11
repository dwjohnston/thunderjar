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

// Setting up a Postgres run data store: creating its schema and bringing its tables up to date,
// with a URL that may. The store itself, `RunDataStore`, only reads and writes, with a URL that
// needn't have those rights.
import { migratePostgres } from "../RunDataStore/migrations.ts";

/** One migration that was applied: its place in the order, and what it does. */
export type AppliedMigration = { id: number; name: string };

export type MigrationResult = {
  /** The migrations this call applied, in order; empty if the database was up to date. */
  applied: AppliedMigration[];
  /** The database's version afterwards. */
  version: number;
};

export interface RunDataStoreMigrator {
  /**
   * Brings `schema`, in the Postgres database at `url`, up to the latest migration, creating it if
   * it's missing. Safe to run again. Rejects with the driver's error, whose message may hold `url`.
   */
  migratePostgres(url: string, schema: string): Promise<MigrationResult>;
}

/** The real migrator. Built only at an entry point. */
export function createRunDataStoreMigratorService(): RunDataStoreMigrator {
  return {
    migratePostgres: async (url, schema) => {
      const { applied, version } = await migratePostgres(url, schema);
      return { applied: applied.map(({ id, name }) => ({ id, name })), version };
    },
  };
}
