// The run data store over the relational tables (tables.ts), behind the same RunDataStore
// interface as the record stores: one for a SQLite file, one for Postgres. Not used yet: the
// config's `runDataStore` still opens the record stores.
//
// A record is split into rows (rows.ts) as it's written, and put back together as it's read.
// Every write is an upsert, in one transaction: rows are never deleted, as the shared database's
// writer role may only insert, select and update. So re-recording a run replaces its rows, but a
// turn, model or measure it no longer has stays. Runs only ever gain them: measures by pass.
import { SQL, type TransactionSQL } from "bun";
import { Database } from "bun:sqlite";
import { runTotals } from "../../../cli/format.ts";
import { migrateSqlite } from "../migrations.ts";
import {
  type ContainerRunRecord,
  markedRuns,
  postgresRunner,
  type PostgresStoreOptions,
  type RunDataStore,
  RunDataStoreError,
} from "../RunDataStore.ts";
import {
  type ContainerRunRow,
  containerRunFromRows,
  containerRunRows,
  type ExecutionRow,
  executionFromRow,
  executionRow,
  type MeasureRow,
  type ParameterRow,
  type PermutationRow,
  type TokenCostRow,
  type TurnRow,
} from "./rows.ts";
import * as T from "./tables.ts";

type Row = Record<string, unknown>;

/** What the store needs of a database: its dialect's statements, run with `?` placeholders. */
type Db = {
  /** The rows of `query`, decoded as `table`'s columns. */
  all(table: T.Table, query: string, params: unknown[]): Promise<Row[]>;
  run(query: string, params: unknown[]): Promise<void>;
};

type Dialect = {
  dialect: T.Dialect;
  schema?: string;
};

const name = (d: Dialect, table: T.Table) => T.tableName(table, d.dialect, d.schema);

/** A column as it's selected: Postgres's JSON as text, so JSON's null and SQL's NULL differ. */
const selected = (d: Dialect, table: T.Table, column: string) =>
  d.dialect === "postgres" && T.typeOf(table, column) === "json" ? `${column}::text AS ${column}` : column;

const selectFrom = (d: Dialect, table: T.Table) => `SELECT ${Object.keys(table.columns).map((c) => selected(d, table, c)).join(", ")} FROM ${name(d, table)}`;

/** A value as it's bound: JSON as text, undefined as NULL. */
const encode = (table: T.Table, column: string, value: unknown) =>
  T.typeOf(table, column) === "json" ? (value === undefined ? null : JSON.stringify(value)) : value === undefined ? null : value;

/** A row as it's read: JSON parsed, SQL's NULL in JSON undefined, and Postgres's BIGINTs numbers. */
export function decode(table: T.Table, row: Row): Row {
  return Object.fromEntries(
    Object.entries(row).map(([column, value]) => {
      // A column of no table, e.g. a count, as it came.
      if (!(column in table.columns)) return [column, value];
      const type = T.typeOf(table, column);
      if (type === "json") return [column, value === null ? undefined : JSON.parse(value as string)];
      if ((type === "bigint" || type === "real") && value !== null) return [column, Number(value)];
      return [column, value];
    }),
  );
}

/**
 * Inserts `row` into `table`, or, if its primary key is taken, updates the rest of its columns,
 * or leaves it as it was if `keep`.
 */
async function upsert(db: Db, d: Dialect, table: T.Table, row: Row, keep = false): Promise<void> {
  const columns = Object.keys(table.columns);
  const placeholders = columns.map((c) => (d.dialect === "postgres" && T.typeOf(table, c) === "json" ? "?::text::jsonb" : "?"));
  const rest = columns.filter((c) => !table.primaryKey.includes(c));
  const onConflict = keep || rest.length === 0 ? "DO NOTHING" : `DO UPDATE SET ${rest.map((c) => `${c} = excluded.${c}`).join(", ")}`;
  await db.run(
    `INSERT INTO ${name(d, table)} (${columns.join(", ")}) VALUES (${placeholders.join(", ")}) ON CONFLICT (${table.primaryKey.join(", ")}) ${onConflict}`,
    columns.map((c) => encode(table, c, row[c])),
  );
}

/** The store's reads and writes, over `db`, the same for either dialect. */
function operations(d: Dialect, summaries: string) {
  const runsOf = async (db: Db, executionId: string): Promise<ContainerRunRecord[]> => {
    const runs = (await db.all(T.containerRuns, `${selectFrom(d, T.containerRuns)} WHERE execution_id = ? ORDER BY permutation, iteration`, [executionId])) as ContainerRunRow[];
    if (runs.length === 0) return [];
    const ofRuns = `WHERE container_run_id IN (SELECT container_run_id FROM ${name(d, T.containerRuns)} WHERE execution_id = ?)`;
    const [permutations, parameters, turns, tokenCosts, measures] = [
      (await db.all(T.permutations, `${selectFrom(d, T.permutations)} WHERE execution_id = ?`, [executionId])) as PermutationRow[],
      (await db.all(T.permutationParameters, `${selectFrom(d, T.permutationParameters)} WHERE execution_id = ?`, [executionId])) as ParameterRow[],
      (await db.all(T.turns, `${selectFrom(d, T.turns)} ${ofRuns}`, [executionId])) as TurnRow[],
      (await db.all(T.tokenCosts, `${selectFrom(d, T.tokenCosts)} ${ofRuns}`, [executionId])) as TokenCostRow[],
      (await db.all(T.measures, `${selectFrom(d, T.measures)} ${ofRuns}`, [executionId])) as MeasureRow[],
    ];
    return runs.map((run) => {
      const ofRun = <R extends { container_run_id: string }>(rows: R[]) => rows.filter((row) => row.container_run_id === run.container_run_id);
      return containerRunFromRows({
        run,
        permutation: permutations.find((p) => p.permutation === run.permutation)!,
        parameters: parameters.filter((p) => p.permutation === run.permutation),
        turns: ofRun(turns),
        tokenCosts: ofRun(tokenCosts),
        measures: ofRun(measures),
      });
    });
  };

  const writeRun = async (db: Db, record: ContainerRunRecord) => {
    const rows = containerRunRows(record);
    await upsert(db, d, T.harnesses, { harness: record.harnessModel.harness }, true);
    await upsert(db, d, T.permutations, rows.permutation);
    for (const row of rows.parameters) await upsert(db, d, T.permutationParameters, row);
    await upsert(db, d, T.containerRuns, rows.run);
    for (const row of rows.turns) await upsert(db, d, T.turns, row);
    for (const row of rows.tokenCosts) await upsert(db, d, T.tokenCosts, row);
    for (const row of rows.measures) await upsert(db, d, T.measures, row);
  };

  return {
    async recordExecution(db: Db, record: Parameters<RunDataStore["recordExecution"]>[0]) {
      await upsert(db, d, T.tasks, { task: record.task }, true);
      await upsert(db, d, T.executions, executionRow(record));
    },
    writeRun,
    runsOf,
    async recordSummary(db: Db, executionId: string, saved: Parameters<RunDataStore["recordSummary"]>[1]) {
      if (d.dialect === "sqlite") {
        await db.run(`INSERT OR REPLACE INTO ${summaries} (execution_id, saved) VALUES (?, ?)`, [executionId, JSON.stringify(saved)]);
      } else {
        await db.run(
          `INSERT INTO ${summaries} (execution_id, summary, totals) VALUES (?, ?::text::jsonb, ?::text::jsonb)
           ON CONFLICT (execution_id) DO UPDATE SET summary = excluded.summary, totals = excluded.totals`,
          [executionId, JSON.stringify(saved.summary), JSON.stringify(saved.totals)],
        );
      }
    },
    async listExecutions(db: Db) {
      // ULIDs sort by time.
      const rows = await db.all(T.executions, `${selectFrom(d, T.executions)} ORDER BY execution_id DESC`, []);
      return (rows as ExecutionRow[]).map(executionFromRow);
    },
    async getExecution(db: Db, executionId: string) {
      const [row] = await db.all(T.executions, `${selectFrom(d, T.executions)} WHERE execution_id = ?`, [executionId]);
      return row === undefined ? undefined : executionFromRow(row as ExecutionRow);
    },
    async executionsPage(db: Db, query: Parameters<RunDataStore["executionsPage"]>[0]) {
      const where = query.task === undefined ? "" : "WHERE task = ?";
      const params = query.task === undefined ? [] : [query.task];
      const [counted] = await db.all(T.executions, `SELECT count(*) AS total FROM ${name(d, T.executions)} ${where}`, params);
      const total = Number(counted!.total);
      const rows = await db.all(T.executions, `${selectFrom(d, T.executions)} ${where} ORDER BY execution_id DESC LIMIT ? OFFSET ?`, [...params, query.limit, query.offset]);
      const items = [];
      for (const row of rows as ExecutionRow[]) items.push({ ...executionFromRow(row), totals: runTotals(await runsOf(db, row.execution_id)) });
      return { items, total };
    },
    async markPurged(db: Db, ...[executionId, purge, only]: Parameters<RunDataStore["markPostrunsPurged"]>) {
      const marked = markedRuns(await runsOf(db, executionId), purge, only);
      for (const run of marked) {
        await db.run(
          `UPDATE ${name(d, T.containerRuns)} SET purged_at = ?, purged_from = ?, purge_reason = ? WHERE execution_id = ? AND permutation = ? AND iteration = ?`,
          [run.postrunPurge!.purgedAt, run.postrunPurge!.from, run.postrunPurge!.reason ?? null, executionId, run.permutation, run.iteration],
        );
      }
      return marked;
    },
  };
}

/** `db` as a Db. bun:sqlite is synchronous, so each call is done when it returns. */
const sqliteDb = (db: Database): Db => ({
  all: async (table, query, params) => (db.query(query).all(...(params as never[])) as Row[]).map((row) => decode(table, row)),
  run: async (query, params) => void db.query(query).run(...(params as never[])),
});

/**
 * The relational store in the SQLite file at `path`. Reading a missing file is an empty store, and
 * doesn't create it; the first write creates it, and its folder, and migrates it. Throws a
 * RunDataStoreError for a file that isn't a store.
 */
export function relationalSqliteStore(path: string): RunDataStore {
  const d: Dialect = { dialect: "sqlite" };
  const ops = operations(d, "execution_summaries");
  let writer: Database | undefined;
  // One transaction at a time on the one connection: calls that overlap wait their turn.
  let queue: Promise<unknown> = Promise.resolve();

  const fail = (error: unknown): never => {
    throw error instanceof RunDataStoreError ? error : new RunDataStoreError(path, error instanceof Error ? error.message : String(error));
  };

  const forWriting = async (): Promise<Database> => {
    if (writer) return writer;
    await Bun.$`mkdir -p ${path.slice(0, path.lastIndexOf("/")) || "/"}`.quiet();
    try {
      const db = new Database(path, { create: true });
      migrateSqlite(db);
      writer = db;
      return db;
    } catch (error) {
      return fail(error);
    }
  };

  /** Runs `write` in a transaction that holds the write lock, after any already queued. */
  const write = <R>(write: (db: Db) => Promise<R>): Promise<R> => {
    const next = queue.then(async () => {
      const db = await forWriting();
      db.run("BEGIN IMMEDIATE");
      try {
        const result = await write(sqliteDb(db));
        db.run("COMMIT");
        return result;
      } catch (error) {
        db.run("ROLLBACK");
        return fail(error);
      }
    });
    queue = next.catch(() => {});
    return next;
  };

  /** Runs `read` read-only, or gives `empty` if there's no file yet. Never writes the file. */
  const read = async <R>(read: (db: Db) => Promise<R>, empty: R): Promise<R> => {
    if (!writer && !(await Bun.file(path).exists())) return empty;
    let db: Database | undefined;
    try {
      db = writer ?? new Database(path, { readonly: true });
      return await read(sqliteDb(db));
    } catch (error) {
      return fail(error);
    } finally {
      if (db && db !== writer) db.close();
    }
  };

  return {
    recordExecution: (record) => write((db) => ops.recordExecution(db, record)),
    recordContainerRun: (record) => write((db) => ops.writeRun(db, record)),
    recordSummary: (executionId, saved) => write((db) => ops.recordSummary(db, executionId, saved)),
    listExecutions: () => read((db) => ops.listExecutions(db), []),
    getExecution: (executionId) => read((db) => ops.getExecution(db, executionId), undefined),
    executionsPage: (query) => read((db) => ops.executionsPage(db, query), { items: [], total: 0 }),
    containerRunsOf: (executionId) => read((db) => ops.runsOf(db, executionId), []),
    async markPostrunsPurged(executionId, purge, runs) {
      // No file is no runs to mark: don't create one.
      if (!writer && !(await Bun.file(path).exists())) return [];
      return write((db) => ops.markPurged(db, executionId, purge, runs));
    },
    async check() {
      await read((db) => db.all(T.executions, `SELECT 1 AS one FROM ${T.executions.name} LIMIT 1`, []), []);
    },
  };
}

/** `sql`, or a transaction of it, as a Db. */
const postgresDb = (sql: SQL | TransactionSQL): Db => {
  // `?` to `$1`, `$2`, …: no statement here has a `?` of its own.
  const numbered = (query: string) => {
    let n = 0;
    return query.replaceAll("?", () => `$${++n}`);
  };
  return {
    all: async (table, query, params) => ((await sql.unsafe(numbered(query), params)) as Row[]).map((row) => decode(table, row)),
    run: async (query, params) => void (await sql.unsafe(numbered(query), params)),
  };
};

/**
 * The relational store in Postgres at `url`, named `label` in errors, in `schema` or else the
 * connection's search_path. Like postgresStore, it never creates or changes its tables: `db
 * migrate` does, and it checks they're up to date.
 */
export function relationalPostgresStore(url: string, label: string, options: PostgresStoreOptions = {}): RunDataStore {
  // A short idle timeout, so a command's process can exit once its queries are done.
  const sql = new SQL(url, { max: 4, idleTimeout: 1 });
  const d: Dialect = { dialect: "postgres", schema: options.schema };
  const ops = operations(d, options.schema === undefined ? "thunderjar_execution_summaries" : `${options.schema}.thunderjar_execution_summaries`);
  const run = postgresRunner(sql, label, options);
  const write = <R>(write: (db: Db) => Promise<R>) => run(() => sql.begin((tx) => write(postgresDb(tx))) as Promise<R>);
  const read = <R>(read: (db: Db) => Promise<R>) => run(() => read(postgresDb(sql)));

  return {
    recordExecution: (record) => write((db) => ops.recordExecution(db, record)),
    recordContainerRun: (record) => write((db) => ops.writeRun(db, record)),
    recordSummary: (executionId, saved) => write((db) => ops.recordSummary(db, executionId, saved)),
    listExecutions: () => read((db) => ops.listExecutions(db)),
    getExecution: (executionId) => read((db) => ops.getExecution(db, executionId)),
    // One transaction, so its count and its page agree.
    executionsPage: (query) => write((db) => ops.executionsPage(db, query)),
    containerRunsOf: (executionId) => read((db) => ops.runsOf(db, executionId)),
    markPostrunsPurged: (executionId, purge, runs) =>
      write(async (db) => {
        // Locked, so a run recorded meanwhile isn't overwritten.
        await db.run(`SELECT 1 FROM ${name(d, T.containerRuns)} WHERE execution_id = ? FOR UPDATE`, [executionId]);
        return ops.markPurged(db, executionId, purge, runs);
      }),
    check: () => run(async () => {}),
  };
}
