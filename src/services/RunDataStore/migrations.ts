// Both stores' schemas, as one ordered list of migrations, each with a Postgres step and a SQLite
// step. `thunderjar db migrate` applies the ones a Postgres database hasn't had, with an admin URL;
// the Postgres store itself only checks that its database is up to date, so its own URL never needs
// the right to create or alter anything. The SQLite store applies them itself, when it first writes.
//
// Migrations only go forward. Never edit or remove one that has been released: a database that
// has it applied won't run it again. Fix a mistake with a new migration.
import { SQL, type TransactionSQL } from "bun";
import type { Database } from "bun:sqlite";
import { createStatements, TABLES } from "./relational/tables.ts";

type Transaction = TransactionSQL;

export type Migration = {
  /** Its place in the order, counting from 1, with no gaps. */
  id: number;
  /** What it does, as `db migrate` prints it. */
  name: string;
  /** Applies it to the tables in `schema`, already quoted, inside a transaction. `name` is the schema's name unquoted. */
  up: (tx: Transaction, schema: string, name: string) => Promise<void>;
  /**
   * Applies it to a SQLite file, inside a transaction. Its tables have no `thunderjar_` prefix, and
   * it has no viewer schema. Every migration in `migrations` has one; a test's may not.
   */
  sqlite?: (db: Database) => void;
};

/** `name` as a quoted SQL identifier. */
export const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;

/** The table recording which migrations a schema has had. */
export const MIGRATIONS_TABLE = "thunderjar_migrations";

/**
 * The schema of read-only views of `schema`'s tables, for a page that reads the database straight
 * from a browser, e.g. through Supabase's Data API. Nothing can read it until someone grants it,
 * by hand: see the tj-config skill.
 */
export const viewerSchema = (schema: string) => `${schema}_viewer`;

const migration2: Migration = {
  id: 2,
  name: "execution summaries table, and read-only views in the viewer schema",
  up: async (tx, schema, name) => {
    await tx.unsafe(`CREATE TABLE ${schema}.thunderjar_execution_summaries (execution_id TEXT PRIMARY KEY, summary JSONB NOT NULL, totals JSONB NOT NULL)`);
    const viewer = quoted(viewerSchema(name));
    const [{ exists, owner }] = await tx`SELECT to_regnamespace(${viewer}) IS NOT NULL AS exists, current_user AS owner`;
    // Created by whoever connected, as the runner may have switched to an owner that can't create
    // schemas; owned by that owner. Or created beforehand by someone who may.
    if (!exists) {
      await tx.unsafe(`RESET ROLE`);
      await tx.unsafe(`CREATE SCHEMA ${viewer} AUTHORIZATION ${quoted(owner)}`);
      await tx.unsafe(`SET LOCAL ROLE ${quoted(owner)}`);
    }
    // Views run as their owner, this schema's, so whoever may read them needs no right to the tables.
    // Each execution with its totals, null until its summary is saved.
    await tx.unsafe(`CREATE VIEW ${viewer}.executions AS
      SELECT e.execution_id, e.record, s.totals
      FROM ${schema}.thunderjar_executions e LEFT JOIN ${schema}.thunderjar_execution_summaries s USING (execution_id)`);
    await tx.unsafe(`CREATE VIEW ${viewer}.execution_summaries AS SELECT execution_id, summary FROM ${schema}.thunderjar_execution_summaries`);
    await tx.unsafe(`CREATE VIEW ${viewer}.container_runs AS SELECT execution_id, permutation, iteration, record FROM ${schema}.thunderjar_container_runs`);
  },
  // IF NOT EXISTS: files written before SQLite had migrations already have it.
  sqlite: (db) => db.run("CREATE TABLE IF NOT EXISTS execution_summaries (execution_id TEXT PRIMARY KEY, saved TEXT NOT NULL)"),
};

const migration3: Migration = {
  id: 3,
  name: "relational tables, beside the record tables",
  // See relational/tables.ts. Created as the schema's owner, so its default privileges grant the
  // writer role what it has on the record tables.
  up: async (tx, schema) => {
    for (const table of TABLES) for (const statement of createStatements(table, "postgres", schema)) await tx.unsafe(statement);
  },
  sqlite: (db) => {
    for (const table of TABLES) for (const statement of createStatements(table, "sqlite")) db.run(statement);
  },
};

export const migrations: readonly Migration[] = [
  {
    id: 1,
    name: "executions and container runs tables",
    // IF NOT EXISTS: databases set up before migrations existed already have these tables.
    up: async (tx, schema) => {
      await tx.unsafe(`CREATE TABLE IF NOT EXISTS ${schema}.thunderjar_executions (execution_id TEXT PRIMARY KEY, record JSONB NOT NULL)`);
      await tx.unsafe(`CREATE TABLE IF NOT EXISTS ${schema}.thunderjar_container_runs (
        execution_id TEXT NOT NULL,
        permutation INTEGER NOT NULL,
        iteration INTEGER NOT NULL,
        record JSONB NOT NULL,
        PRIMARY KEY (execution_id, permutation, iteration)
      )`);
    },
    // IF NOT EXISTS: files written before SQLite had migrations already have these tables.
    sqlite: (db) => {
      db.run("CREATE TABLE IF NOT EXISTS executions (execution_id TEXT PRIMARY KEY, record TEXT NOT NULL)");
      db.run(`CREATE TABLE IF NOT EXISTS container_runs (
        execution_id TEXT NOT NULL,
        permutation INTEGER NOT NULL,
        iteration INTEGER NOT NULL,
        record TEXT NOT NULL,
        PRIMARY KEY (execution_id, permutation, iteration)
      )`);
    },
  },
  migration2,
  migration3,
];

/** The version this thunderjar needs: its last migration's id. */
export const LATEST_VERSION = migrations.at(-1)!.id;

export type MigrateResult = {
  /** The migrations this call applied, in order; empty if the database was up to date. */
  applied: Migration[];
  /** The database's version afterwards. */
  version: number;
};

/**
 * Brings `schema` up to the latest migration, creating it if it's missing: what `db migrate` does,
 * with a URL that may. Each migration is applied in its own transaction with its record in
 * MIGRATIONS_TABLE, so a failure leaves the database at the last one that worked. Two runs at once
 * take turns, by an advisory lock on the schema. Safe to run again.
 */
export async function migratePostgres(url: string, schema: string, list: readonly Migration[] = migrations): Promise<MigrateResult> {
  const sql = new SQL(url, { max: 1 });
  const table = `${quoted(schema)}.${MIGRATIONS_TABLE}`;
  const applied: Migration[] = [];
  try {
    for (;;) {
      // One transaction per migration: it takes the lock, sees what's applied, and applies the next.
      const next = await sql.begin(async (tx) => {
        await tx`SELECT pg_advisory_xact_lock(hashtext(${`thunderjar migrate ${schema}`}))`;
        // CREATE SCHEMA needs the right to create schemas even when it exists, which its owner may lack.
        const [existing] = await tx`SELECT pg_get_userbyid(nspowner) AS owner, current_user AS me FROM pg_namespace WHERE nspname = ${schema}`;
        if (existing === undefined) await tx.unsafe(`CREATE SCHEMA ${quoted(schema)}`);
        // As the schema's owner, so what's created is its, and its default privileges grant access.
        else if (existing.owner !== existing.me) await tx.unsafe(`SET LOCAL ROLE ${quoted(existing.owner)}`);
        await tx.unsafe(`CREATE TABLE IF NOT EXISTS ${table} (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
        const [{ version }] = await tx.unsafe(`SELECT coalesce(max(id), 0)::int AS version FROM ${table}`);
        const migration = list.find((m) => m.id === version + 1);
        if (migration === undefined) return { version };
        await migration.up(tx, quoted(schema), schema);
        await tx.unsafe(`INSERT INTO ${table} (id, name) VALUES ($1, $2)`, [migration.id, migration.name]);
        return { migration };
      });
      if ("version" in next) return { applied, version: next.version };
      applied.push(next.migration);
    }
  } finally {
    await sql.close();
  }
}

/**
 * Brings the SQLite file `db` up to the latest migration of `list`. Each migration is applied in its
 * own transaction with its record in MIGRATIONS_TABLE, so a failure leaves the file at the last one
 * that worked, and throws. Safe to run again.
 */
export function migrateSqlite(db: Database, list: readonly Migration[] = migrations): MigrateResult {
  db.run(`CREATE TABLE IF NOT EXISTS ${MIGRATIONS_TABLE} (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
  const current = () => (db.query(`SELECT coalesce(max(id), 0) AS version FROM ${MIGRATIONS_TABLE}`).get() as { version: number }).version;
  const record = db.query(`INSERT INTO ${MIGRATIONS_TABLE} (id, name) VALUES (?, ?)`);
  const applied: Migration[] = [];
  // IMMEDIATE takes the write lock before reading the version, so two processes opening one file
  // at once can't both apply the same migration.
  const step = db.transaction((): Migration | undefined => {
    const migration = list.find((m) => m.id === current() + 1);
    if (migration === undefined) return undefined;
    if (migration.sqlite === undefined) throw new Error(`Migration ${migration.id}, ${migration.name}, has no SQLite step.`);
    migration.sqlite(db);
    record.run(migration.id, migration.name);
    return migration;
  });
  for (let migration = step.immediate(); migration !== undefined; migration = step.immediate()) applied.push(migration);
  return { applied, version: current() };
}
