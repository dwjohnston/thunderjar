// Both stores' schemas, as one ordered list of migrations, each with a Postgres step and a SQLite
// step. `thunderjar db migrate` applies the ones a Postgres database hasn't had, with an admin URL;
// the Postgres store itself only checks that its database is up to date, so its own URL never needs
// the right to create or alter anything. The SQLite store applies them itself, when it first writes.
//
// Migrations only go forward. Never edit or remove one that has been released: a database that
// has it applied won't run it again. Fix a mistake with a new migration.
import { SQL, type TransactionSQL } from "bun";
import type { Database } from "bun:sqlite";
import { backfillPostgres } from "./relational/relationalStore.ts";
import { AT_MIGRATION_3, createStatements, type Table, tableName } from "./relational/tables.ts";
import * as T from "./relational/tables.ts";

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
    for (const table of AT_MIGRATION_3.all) for (const statement of createStatements(table, "postgres", schema)) await tx.unsafe(statement);
  },
  sqlite: (db) => {
    for (const table of AT_MIGRATION_3.all) for (const statement of createStatements(table, "sqlite")) db.run(statement);
  },
};

/** The record tables, which migration 4 makes read-only. */
const RECORD_TABLES = ["executions", "container_runs"];

const READ_ONLY_MESSAGE = "is read-only: since migration 4, run data is in the relational tables. Upgrade thunderjar.";

const migration4: Migration = {
  id: 4,
  name: "records copied into the relational tables, record tables made read-only, viewer views rebuilt over the new tables",
  up: async (tx, schema, name) => {
    await backfillPostgres(tx, schema);

    // A statement trigger refuses every change, whoever makes it: the writer's grants stay as they are.
    await tx.unsafe(`CREATE FUNCTION ${schema}.thunderjar_read_only() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION '% ${READ_ONLY_MESSAGE}', TG_TABLE_NAME; END $$`);
    for (const table of RECORD_TABLES) {
      await tx.unsafe(`CREATE TRIGGER thunderjar_read_only BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON ${schema}.thunderjar_${table}
        FOR EACH STATEMENT EXECUTE FUNCTION ${schema}.thunderjar_read_only()`);
    }

    // The views the viewer reads, over the relational tables, each named for its table, with each
    // container run's rows by execution. A dropped view loses its grants, so whoever could read the
    // old views, e.g. Supabase's anon role, is granted every view again.
    const viewer = quoted(viewerSchema(name));
    const readers = (
      (await tx`SELECT DISTINCT a.grantee::regrole::text AS grantee FROM pg_class c, aclexplode(c.relacl) a
        WHERE c.relnamespace = to_regnamespace(${viewer}) AND c.relname IN ('executions', 'container_runs')
          AND a.privilege_type = 'SELECT' AND a.grantee <> 0 AND a.grantee <> c.relowner`) as { grantee: string }[]
    ).map((row) => row.grantee);
    await tx.unsafe(`DROP VIEW ${viewer}.executions, ${viewer}.container_runs`);
    const t = (table: string) => `${schema}.thunderjar_${table}`;
    await tx.unsafe(`CREATE VIEW ${viewer}.executions AS
      SELECT e.*, s.totals FROM ${t("executions_v2")} e LEFT JOIN ${t("execution_summaries")} s USING (execution_id)`);
    await tx.unsafe(`CREATE VIEW ${viewer}.container_runs AS SELECT * FROM ${t("container_runs_v2")}`);
    await tx.unsafe(`CREATE VIEW ${viewer}.permutations AS SELECT * FROM ${t("permutations")}`);
    await tx.unsafe(`CREATE VIEW ${viewer}.permutation_parameters AS SELECT * FROM ${t("permutation_parameters")}`);
    for (const table of ["turns", "token_costs", "measures"]) {
      await tx.unsafe(`CREATE VIEW ${viewer}.${table} AS
        SELECT r.execution_id, x.* FROM ${t(table)} x JOIN ${t("container_runs_v2")} r USING (container_run_id)`);
    }
    for (const reader of readers) await tx.unsafe(`GRANT SELECT ON ALL TABLES IN SCHEMA ${viewer} TO ${reader}`);
  },
  // A file older than this is deleted, not migrated (relationalStore.ts), so there's nothing to copy.
  sqlite: (db) => {
    for (const table of RECORD_TABLES) {
      for (const change of ["INSERT", "UPDATE", "DELETE"]) {
        db.run(`CREATE TRIGGER ${table}_read_only_${change.toLowerCase()} BEFORE ${change} ON ${table}
          BEGIN SELECT RAISE(ABORT, '${table} ${READ_ONLY_MESSAGE}'); END`);
      }
    }
  },
};

/**
 * Views the viewer reads to show metrics as the store has them, with no project code: each
 * task's description, each harness's collectors version, each task's groups of runs by complete
 * metrics hash, each group's metric definitions, and each run's metric values of its current pass.
 * Whoever could read the viewer's views is granted these too.
 */
const migration5: Migration = {
  id: 5,
  name: "viewer views of tasks, harnesses, metric groups, their metrics, and metric values",
  up: async (tx, schema, name) => {
    const viewer = quoted(viewerSchema(name));
    const readers = (
      (await tx`SELECT DISTINCT a.grantee::regrole::text AS grantee FROM pg_class c, aclexplode(c.relacl) a
        WHERE c.relnamespace = to_regnamespace(${viewer}) AND c.relname = 'executions'
          AND a.privilege_type = 'SELECT' AND a.grantee <> 0 AND a.grantee <> c.relowner`) as { grantee: string }[]
    ).map((row) => row.grantee);
    const t = (table: string) => `${schema}.thunderjar_${table}`;
    await tx.unsafe(`CREATE VIEW ${viewer}.tasks AS SELECT task, description FROM ${t("tasks")}`);
    await tx.unsafe(`CREATE VIEW ${viewer}.harnesses AS SELECT harness, collectors_version FROM ${t("harnesses")}`);
    await tx.unsafe(`CREATE VIEW ${viewer}.metric_groups AS
      SELECT task, metrics_hash, max(execution_id) AS latest_execution_id, count(*)::int AS runs
      FROM ${t("container_runs_v2")} WHERE metrics_hash IS NOT NULL GROUP BY task, metrics_hash`);
    await tx.unsafe(`CREATE VIEW ${viewer}.group_metrics AS
      SELECT DISTINCT r.metrics_hash, m.task, m.measurement, m.metric_hash, m.measurement_hash, m.metric, m.stat, m.better, m.score_source
      FROM ${t("metric_definitions")} m
      JOIN ${t("metric_values")} v ON v.measurement = m.measurement AND v.metric_hash = m.metric_hash
      JOIN ${t("container_runs_v2")} r ON r.container_run_id = v.container_run_id AND r.measured_pass = v.pass AND r.task = m.task
      WHERE r.metrics_hash IS NOT NULL`);
    await tx.unsafe(`CREATE VIEW ${viewer}.metric_values AS
      SELECT r.execution_id, v.* FROM ${t("metric_values")} v
      JOIN ${t("container_runs_v2")} r ON r.container_run_id = v.container_run_id AND r.measured_pass = v.pass`);
    for (const reader of readers) await tx.unsafe(`GRANT SELECT ON ALL TABLES IN SCHEMA ${viewer} TO ${reader}`);
  },
  // A SQLite file has no viewer schema.
  sqlite: () => {},
};

/** The project migration 6 gives rows recorded before projects. `db migrate --rename-project` renames it. */
export const DEFAULT_PROJECT = "default";

/** Whoever may read `viewer`'s views but doesn't own them, e.g. Supabase's anon role. */
async function viewerReaders(tx: Transaction, viewer: string): Promise<string[]> {
  return (
    (await tx`SELECT DISTINCT a.grantee::regrole::text AS grantee FROM pg_class c, aclexplode(c.relacl) a
      WHERE c.relnamespace = to_regnamespace(${viewer}) AND c.relname = 'executions'
        AND a.privilege_type = 'SELECT' AND a.grantee <> 0 AND a.grantee <> c.relowner`) as { grantee: string }[]
  ).map((row) => row.grantee);
}

/** The tables keyed by a name, whose primary keys migration 6 puts `project` first in. */
const KEYED_BY_NAME = [T.tasks, T.harnesses, T.measurementDefinitions, T.metricDefinitions];

/**
 * Projects, so several share one schema and never see each other's runs: a `project` column on
 * the tables keyed by a name, first in their primary keys, and on executions and container runs.
 * Rows recorded before it are DEFAULT_PROJECT's. The viewer's views gain the column too.
 */
const migration6: Migration = {
  id: 6,
  name: `projects: a project column, "${DEFAULT_PROJECT}" for runs recorded before it`,
  up: async (tx, schema, name) => {
    for (const table of T.PROJECT_TABLES) {
      const t = tableName(table, "postgres", schema);
      await tx.unsafe(`ALTER TABLE ${t} ADD COLUMN project TEXT NOT NULL DEFAULT '${DEFAULT_PROJECT}'`);
      await tx.unsafe(`ALTER TABLE ${t} ALTER COLUMN project DROP DEFAULT`);
    }
    for (const table of KEYED_BY_NAME) {
      const t = tableName(table, "postgres", schema);
      const [{ constraint }] = await tx`SELECT conname AS constraint FROM pg_constraint WHERE conrelid = ${t}::regclass AND contype = 'p'`;
      await tx.unsafe(`ALTER TABLE ${t} DROP CONSTRAINT ${quoted(constraint)}, ADD PRIMARY KEY (${table.primaryKey.join(", ")})`);
    }
    for (const table of [T.executions, T.containerRuns]) {
      await tx.unsafe(`CREATE INDEX thunderjar_${table.name}_project ON ${tableName(table, "postgres", schema)} (project)`);
    }

    // A view's columns are fixed when it's made, so those over these tables are made again, with
    // `project`, and granted again to whoever could read them.
    const viewer = quoted(viewerSchema(name));
    const readers = await viewerReaders(tx, viewer);
    const t = (table: string) => `${schema}.thunderjar_${table}`;
    await tx.unsafe(`DROP VIEW ${viewer}.executions, ${viewer}.container_runs, ${viewer}.tasks, ${viewer}.harnesses, ${viewer}.metric_groups, ${viewer}.group_metrics`);
    await tx.unsafe(`CREATE VIEW ${viewer}.executions AS
      SELECT e.*, s.totals FROM ${t("executions_v2")} e LEFT JOIN ${t("execution_summaries")} s USING (execution_id)`);
    await tx.unsafe(`CREATE VIEW ${viewer}.container_runs AS SELECT * FROM ${t("container_runs_v2")}`);
    await tx.unsafe(`CREATE VIEW ${viewer}.tasks AS SELECT project, task, description FROM ${t("tasks")}`);
    await tx.unsafe(`CREATE VIEW ${viewer}.harnesses AS SELECT project, harness, collectors_version FROM ${t("harnesses")}`);
    await tx.unsafe(`CREATE VIEW ${viewer}.metric_groups AS
      SELECT project, task, metrics_hash, max(execution_id) AS latest_execution_id, count(*)::int AS runs
      FROM ${t("container_runs_v2")} WHERE metrics_hash IS NOT NULL GROUP BY project, task, metrics_hash`);
    await tx.unsafe(`CREATE VIEW ${viewer}.group_metrics AS
      SELECT DISTINCT r.metrics_hash, m.project, m.task, m.measurement, m.metric_hash, m.measurement_hash, m.metric, m.stat, m.better, m.score_source
      FROM ${t("metric_definitions")} m
      JOIN ${t("metric_values")} v ON v.measurement = m.measurement AND v.metric_hash = m.metric_hash
      JOIN ${t("container_runs_v2")} r ON r.container_run_id = v.container_run_id AND r.measured_pass = v.pass AND r.task = m.task AND r.project = m.project
      WHERE r.metrics_hash IS NOT NULL`);
    for (const reader of readers) await tx.unsafe(`GRANT SELECT ON ALL TABLES IN SCHEMA ${viewer} TO ${reader}`);
  },
  // SQLite can't change a primary key, so the tables keyed by a name are made again and copied.
  // The store renames DEFAULT_PROJECT to its own project once this is applied: a file is one project's.
  sqlite: (db) => {
    for (const table of [T.executions, T.containerRuns]) {
      db.run(`ALTER TABLE ${table.name} ADD COLUMN project TEXT NOT NULL DEFAULT '${DEFAULT_PROJECT}'`);
      db.run(`CREATE INDEX ${table.name}_project ON ${table.name} (project)`);
    }
    for (const table of KEYED_BY_NAME) rebuildWithProject(db, table);
  },
};

/** Makes SQLite's `table` again as it's described now, its rows copied in as DEFAULT_PROJECT's. */
function rebuildWithProject(db: Database, table: Table): void {
  const old = `${table.name}_before_projects`;
  db.run(`ALTER TABLE ${table.name} RENAME TO ${old}`);
  for (const statement of createStatements(table, "sqlite")) db.run(statement);
  const columns = Object.keys(table.columns).filter((c) => c !== "project");
  db.run(`INSERT INTO ${table.name} (project, ${columns.join(", ")}) SELECT '${DEFAULT_PROJECT}', ${columns.join(", ")} FROM ${old}`);
  db.run(`DROP TABLE ${old}`);
}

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
  migration4,
  migration5,
  migration6,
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
        if (migration === undefined) {
          refuseNewer(version, list);
          return { version };
        }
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
 * Throws if a database at `version` was migrated by a newer thunderjar than one that knows `list`:
 * every project that shares it must upgrade before using it.
 */
function refuseNewer(version: number, list: readonly Migration[]): void {
  const latest = list.at(-1)?.id ?? 0;
  if (version > latest) throw new Error(newerMessage(version, latest));
}

/** Why a database at `version` can't be used by a thunderjar whose latest migration is `latest`. */
export const newerMessage = (version: number, latest: number) =>
  `The run data store is at version ${version}, migrated by a newer thunderjar; this one knows up to version ${latest}.\nUpgrade thunderjar in this project before using it.`;

/**
 * Brings the SQLite file `db` up to the latest migration of `list`. Each migration is applied in its
 * own transaction with its record in MIGRATIONS_TABLE, so a failure leaves the file at the last one
 * that worked, and throws. Safe to run again.
 */
export function migrateSqlite(db: Database, list: readonly Migration[] = migrations): MigrateResult {
  db.run(`CREATE TABLE IF NOT EXISTS ${MIGRATIONS_TABLE} (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
  const current = () => (db.query(`SELECT coalesce(max(id), 0) AS version FROM ${MIGRATIONS_TABLE}`).get() as { version: number }).version;
  const record = db.query(`INSERT INTO ${MIGRATIONS_TABLE} (id, name) VALUES (?, ?)`);
  refuseNewer(current(), list);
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
