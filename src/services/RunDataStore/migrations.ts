// The Postgres store's schema, as an ordered list of migrations. `thunderjar db migrate` applies
// the ones a database hasn't had, with an admin URL; the store itself only checks that its
// database is up to date, so its own URL never needs the right to create or alter anything.
//
// Migrations only go forward. Never edit or remove one that has been released: a database that
// has it applied won't run it again. Fix a mistake with a new migration.
import { SQL, type TransactionSQL } from "bun";

type Transaction = TransactionSQL;

export type Migration = {
  /** Its place in the order, counting from 1, with no gaps. */
  id: number;
  /** What it does, as `db migrate` prints it. */
  name: string;
  /** Applies it to the tables in `schema`, already quoted, inside a transaction. */
  up: (tx: Transaction, schema: string) => Promise<void>;
};

/** `name` as a quoted SQL identifier. */
export const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;

/** The table recording which migrations a schema has had. */
export const MIGRATIONS_TABLE = "thunderjar_migrations";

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
  },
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
        await migration.up(tx, quoted(schema));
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
