// The run data store over the relational tables (tables.ts), behind the RunDataStore interface:
// one for a SQLite file, one for Postgres. RunDataStore.ts exports them as sqliteStore and
// postgresStore. Migration 4 copies the record tables' records in, by backfillPostgres.
//
// A record is split into rows (rows.ts) as it's written, and put back together as it's read.
// Every write is an upsert, in one transaction: rows are never deleted, as the shared database's
// writer role may only insert, select and update. So re-recording a run replaces its rows, but a
// turn, model or measure it no longer has stays. Runs only ever gain them: measures by pass.
//
// A store is one project's: it reads and writes only rows of its project (tables.ts), so projects
// that share a database never see each other's. One opened with no project reads every project's,
// and refuses to write.
import { SQL, type TransactionSQL } from "bun";
import { Database } from "bun:sqlite";
import { runTotals, type RunTotals } from "../../../cli/format.ts";
import { DEFAULT_PROJECT, LATEST_VERSION, MIGRATIONS_TABLE, migrateSqlite } from "../migrations.ts";
import {
  type ContainerRunRecord,
  type ExecutionRecord,
  markedRuns,
  postgresRunner,
  type PostgresStoreOptions,
  type RunDataStore,
  RunDataStoreError,
  type RunScores,
  type Scoring,
  type MetricDefinition,
  type TaskComparison,
  metricsGroups,
  shownGroup,
  sortedMetrics,
} from "../RunDataStore.ts";
import {
  type ContainerRunRow,
  containerRunsFromTables,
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

type Row = T.Row;

type MetricValueRow = {
  container_run_id: string;
  pass: number;
  measurement: string;
  metric_hash: string;
  metric: string;
  scored_at: string;
  outcome: "scored" | "notApplicable" | "errored";
  value: number | null;
  message: string | null;
};

/** What the store needs of a database: its dialect's statements, run with `?` placeholders. */
type Db = {
  /** The rows of `query`, decoded as `table`'s columns. */
  all(table: T.Table, query: string, params: unknown[]): Promise<Row[]>;
  run(query: string, params: unknown[]): Promise<void>;
};

type Dialect = {
  dialect: T.Dialect;
  schema?: string;
  /** The project read and written; absent, every project is read, and nothing written. */
  project?: string;
  /** The store, as errors name it. */
  label?: string;
};

/** A condition that `column` is the store's project, with `?` for projectParam: any project's if it has none. */
const ofProject = (column = "project") => `${column} = coalesce(?, ${column})`;
const projectParam = (d: Dialect) => d.project ?? null;

/** The store's project, to write rows of. Throws if it has none. */
function writable(d: Dialect): string {
  if (d.project === undefined) throw new RunDataStoreError(d.label ?? "the run data store", "This run data store was opened without a project, so it can only be read.");
  return d.project;
}

const name = (d: Dialect, table: T.Table) => T.tableName(table, d.dialect, d.schema);

/** A column as it's selected: Postgres's JSON as text, so JSON's null and SQL's NULL differ. */
const selected = (d: Dialect, table: T.Table, column: string) =>
  d.dialect === "postgres" && T.typeOf(table, column) === "json" ? `${column}::text AS ${column}` : column;

const selectFrom = (d: Dialect, table: T.Table) => `SELECT ${Object.keys(table.columns).map((c) => selected(d, table, c)).join(", ")} FROM ${name(d, table)}`;

/** A value as it's bound: JSON as text, undefined as NULL. */
const encode = (table: T.Table, column: string, value: unknown) =>
  T.typeOf(table, column) === "json" ? (value === undefined ? null : JSON.stringify(value)) : value === undefined ? null : value;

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

/**
 * Upserts a container run's row, as upsert does, but keeps its metrics hash while its measured
 * pass is the same: a run recorded again, e.g. as it was, keeps its scores, and one remeasured
 * isn't scored until its new pass is.
 */
async function upsertContainerRun(db: Db, d: Dialect, row: ContainerRunRow & { project: string }): Promise<void> {
  const table = T.containerRuns;
  const columns = Object.keys(table.columns);
  const placeholders = columns.map((c) => (d.dialect === "postgres" && T.typeOf(table, c) === "json" ? "?::text::jsonb" : "?"));
  const rest = columns.filter((c) => !table.primaryKey.includes(c) && c !== "metrics_hash");
  await db.run(
    `INSERT INTO ${name(d, table)} AS r (${columns.join(", ")}) VALUES (${placeholders.join(", ")}) ON CONFLICT (${table.primaryKey.join(", ")}) DO UPDATE SET ${rest
      .map((c) => `${c} = excluded.${c}`)
      .join(", ")}, metrics_hash = CASE WHEN r.measured_pass IS NOT DISTINCT FROM excluded.measured_pass THEN r.metrics_hash ELSE NULL END`,
    columns.map((c) => encode(table, c, (row as Row)[c])),
  );
}

/** The largest number of rows upsertMany puts in one statement. */
const ROWS_PER_STATEMENT = 500;

/**
 * Upserts `rows` into `table` as upsert does, many to a statement: of rows with one primary key,
 * the last.
 */
async function upsertMany(db: Db, d: Dialect, table: T.Table, rows: Row[], keep = false): Promise<void> {
  const byKey = new Map(rows.map((row) => [JSON.stringify(table.primaryKey.map((c) => row[c])), row]));
  const unique = [...byKey.values()];
  const columns = Object.keys(table.columns);
  const rest = columns.filter((c) => !table.primaryKey.includes(c));
  const onConflict = keep || rest.length === 0 ? "DO NOTHING" : `DO UPDATE SET ${rest.map((c) => `${c} = excluded.${c}`).join(", ")}`;
  const tuple = `(${columns.map((c) => (d.dialect === "postgres" && T.typeOf(table, c) === "json" ? "?::text::jsonb" : "?")).join(", ")})`;
  for (let start = 0; start < unique.length; start += ROWS_PER_STATEMENT) {
    const chunk = unique.slice(start, start + ROWS_PER_STATEMENT);
    await db.run(
      `INSERT INTO ${name(d, table)} (${columns.join(", ")}) VALUES ${chunk.map(() => tuple).join(", ")} ON CONFLICT (${table.primaryKey.join(", ")}) ${onConflict}`,
      chunk.flatMap((row) => columns.map((c) => encode(table, c, row[c]))),
    );
  }
}

/**
 * Writes `executions` and `runs`, records as the record tables held them, into the relational
 * tables, as recording each would, but many rows to a statement. Throws if two runs would have
 * one container run ID, which runs of two permutations with one hash would: one would be lost.
 */
async function copyRecords(db: Db, d: Dialect, executions: ExecutionRecord[], runs: ContainerRunRecord[]): Promise<void> {
  const split = runs.map(containerRunRows);
  const seen = new Map<string, ContainerRunRecord>();
  for (const [index, rows] of split.entries()) {
    const other = seen.get(rows.run.container_run_id);
    const run = runs[index]!;
    if (other !== undefined) {
      throw new Error(
        `Container runs ${other.executionId} ${other.permutation}-${other.iteration} and ${run.permutation}-${run.iteration} have one ID, ${rows.run.container_run_id}: their permutations have one hash. Nothing was copied.`,
      );
    }
    seen.set(rows.run.container_run_id, run);
  }
  // As the tables were when migration 4 ran it, before migration 6 added projects.
  const V3 = T.AT_MIGRATION_3;
  const tasks = [...new Set([...executions.map((e) => e.task), ...runs.map((r) => r.task)])];
  await upsertMany(db, d, V3.tasks, tasks.map((task) => ({ task })), true);
  await upsertMany(db, d, V3.harnesses, [...new Set(runs.map((r) => r.harnessModel.harness))].map((harness) => ({ harness })), true);
  await upsertMany(db, d, V3.executions, executions.map(executionRow));
  await upsertMany(db, d, T.permutations, split.map((rows) => rows.permutation));
  await upsertMany(db, d, T.permutationParameters, split.flatMap((rows) => rows.parameters));
  await upsertMany(db, d, V3.containerRuns, split.map((rows) => rows.run));
  await upsertMany(db, d, T.turns, split.flatMap((rows) => rows.turns));
  await upsertMany(db, d, T.tokenCosts, split.flatMap((rows) => rows.tokenCosts));
  await upsertMany(db, d, T.measures, split.flatMap((rows) => rows.measures));
}

/**
 * Copies every record in the record tables of `schema`, already quoted, into its relational
 * tables: migration 4's backfill. Each `result` becomes a run's latest pass, each of its
 * `earlierResults` a lower one. Returns how many it copied.
 */
export async function backfillPostgres(tx: TransactionSQL, schema: string): Promise<{ executions: number; containerRuns: number }> {
  const d: Dialect = { dialect: "postgres", schema };
  const executions = (await tx.unsafe(`SELECT record FROM ${schema}.thunderjar_executions ORDER BY execution_id`)) as { record: ExecutionRecord }[];
  const runs = (await tx.unsafe(`SELECT record FROM ${schema}.thunderjar_container_runs ORDER BY execution_id, permutation, iteration`)) as {
    record: ContainerRunRecord;
  }[];
  await copyRecords(
    postgresDb(tx),
    d,
    executions.map((row) => row.record),
    runs.map((row) => row.record),
  );
  return { executions: executions.length, containerRuns: runs.length };
}

/** The store's reads and writes, over `db`, the same for either dialect. */
function operations(d: Dialect, summaries: string) {
  /** The totals saved with the summaries of `executionIds`, in one query, by execution ID. */
  const savedTotals = async (db: Db, executionIds: string[]): Promise<Map<string, RunTotals>> => {
    if (executionIds.length === 0) return new Map();
    const totals = d.dialect === "sqlite" ? "json_extract(saved, '$.totals')" : "totals::text";
    const rows = await db.all(T.executions, `SELECT execution_id, ${totals} AS totals FROM ${summaries} WHERE execution_id IN (${executionIds.map(() => "?").join(", ")})`, executionIds);
    return new Map(rows.map((row) => [row.execution_id as string, JSON.parse(row.totals as string) as RunTotals]));
  };
  const runsOf = async (db: Db, executionId: string): Promise<ContainerRunRecord[]> => {
    const runs = (await db.all(T.containerRuns, `${selectFrom(d, T.containerRuns)} WHERE execution_id = ? AND ${ofProject()} ORDER BY permutation, iteration`, [
      executionId,
      projectParam(d),
    ])) as ContainerRunRow[];
    // Another project's execution has none: its other rows aren't read.
    if (runs.length === 0) return [];
    const ofRuns = `WHERE container_run_id IN (SELECT container_run_id FROM ${name(d, T.containerRuns)} WHERE execution_id = ?)`;
    const [permutations, parameters, turns, tokenCosts, measures] = [
      (await db.all(T.permutations, `${selectFrom(d, T.permutations)} WHERE execution_id = ?`, [executionId])) as PermutationRow[],
      (await db.all(T.permutationParameters, `${selectFrom(d, T.permutationParameters)} WHERE execution_id = ?`, [executionId])) as ParameterRow[],
      (await db.all(T.turns, `${selectFrom(d, T.turns)} ${ofRuns}`, [executionId])) as TurnRow[],
      (await db.all(T.tokenCosts, `${selectFrom(d, T.tokenCosts)} ${ofRuns}`, [executionId])) as TokenCostRow[],
      (await db.all(T.measures, `${selectFrom(d, T.measures)} ${ofRuns}`, [executionId])) as MeasureRow[],
    ];
    return containerRunsFromTables({ runs, permutations, parameters, turns, tokenCosts, measures });
  };

  /** See RunDataStore's containerRunsOfTask: six queries, however many executions the task has. */
  const runsOfTask = async (db: Db, task: string): Promise<ContainerRunRecord[]> => {
    const runs = (await db.all(
      T.containerRuns,
      `${selectFrom(d, T.containerRuns)} WHERE task = ? AND ${ofProject()} ORDER BY execution_id DESC, permutation, iteration`,
      [task, projectParam(d)],
    )) as ContainerRunRow[];
    if (runs.length === 0) return [];
    const taskRuns = `SELECT container_run_id FROM ${name(d, T.containerRuns)} WHERE task = ? AND ${ofProject()}`;
    const taskExecutions = `SELECT execution_id FROM ${name(d, T.containerRuns)} WHERE task = ? AND ${ofProject()}`;
    const params = [task, projectParam(d)];
    // Independent reads, so Postgres answers them at once rather than one round trip after another.
    const [permutations, parameters, turns, tokenCosts, measures] = await Promise.all([
      db.all(T.permutations, `${selectFrom(d, T.permutations)} WHERE execution_id IN (${taskExecutions})`, params) as Promise<PermutationRow[]>,
      db.all(T.permutationParameters, `${selectFrom(d, T.permutationParameters)} WHERE execution_id IN (${taskExecutions})`, params) as Promise<ParameterRow[]>,
      db.all(T.turns, `${selectFrom(d, T.turns)} WHERE container_run_id IN (${taskRuns})`, params) as Promise<TurnRow[]>,
      db.all(T.tokenCosts, `${selectFrom(d, T.tokenCosts)} WHERE container_run_id IN (${taskRuns})`, params) as Promise<TokenCostRow[]>,
      db.all(T.measures, `${selectFrom(d, T.measures)} WHERE container_run_id IN (${taskRuns})`, params) as Promise<MeasureRow[]>,
    ]);
    const ofExecution = <R extends { execution_id: string }>(rows: R[]) => Map.groupBy(rows, (row) => row.execution_id);
    const permutationsBy = ofExecution(permutations);
    const parametersBy = ofExecution(parameters);
    return [...ofExecution(runs)].flatMap(([executionId, ofIt]) =>
      containerRunsFromTables({ runs: ofIt, permutations: permutationsBy.get(executionId) ?? [], parameters: parametersBy.get(executionId) ?? [], turns, tokenCosts, measures }),
    );
  };

  const writeRun = async (db: Db, record: ContainerRunRecord) => {
    const project = writable(d);
    const rows = containerRunRows(record);
    const versions = rows.measures.flatMap((m) => (m.collectors_version === null ? [] : [m.collectors_version]));
    // The highest collectors version seen: a run with a lower one, or none, never lowers it.
    await db.run(
      `INSERT INTO ${name(d, T.harnesses)} AS h (project, harness, collectors_version) VALUES (?, ?, ?) ON CONFLICT (project, harness) DO UPDATE SET collectors_version =
        CASE WHEN h.collectors_version IS NULL OR excluded.collectors_version > h.collectors_version THEN excluded.collectors_version ELSE h.collectors_version END`,
      [project, record.harnessModel.harness, versions.length === 0 ? null : Math.max(...versions)],
    );
    await upsert(db, d, T.permutations, rows.permutation);
    for (const row of rows.parameters) await upsert(db, d, T.permutationParameters, row);
    await upsertContainerRun(db, d, { ...rows.run, project });
    for (const row of rows.turns) await upsert(db, d, T.turns, row);
    for (const row of rows.tokenCosts) await upsert(db, d, T.tokenCosts, row);
    for (const row of rows.measures) await upsert(db, d, T.measures, row);
  };

  /** Records `scoring`: see RunDataStore's recordScores. */
  const recordScores = async (db: Db, scoring: Scoring) => {
    const project = writable(d);
    // Only runs recorded, of this project, at the pass scored.
    const passes = new Map<string, number | null>();
    const ids = scoring.runs.map((r) => r.containerRunId);
    for (let start = 0; start < ids.length; start += ROWS_PER_STATEMENT) {
      const chunk = ids.slice(start, start + ROWS_PER_STATEMENT);
      const found = (await db.all(
        T.containerRuns,
        `SELECT container_run_id, measured_pass FROM ${name(d, T.containerRuns)} WHERE project = ? AND container_run_id IN (${chunk.map(() => "?").join(", ")})`,
        [project, ...chunk],
      )) as Pick<ContainerRunRow, "container_run_id" | "measured_pass">[];
      for (const row of found) passes.set(row.container_run_id, row.measured_pass);
    }
    const current = scoring.runs.filter((r) => passes.get(r.containerRunId) === r.pass);

    await upsert(db, d, T.tasks, { project, task: scoring.task, description: scoring.description }, scoring.description === undefined);
    const [full, bare] = [scoring.measurements.filter((m) => "config" in m), scoring.measurements.filter((m) => !("config" in m))];
    const definitionRow = (m: Scoring["measurements"][number]) => ({ project, task: m.task, measurement: m.measurement, measurement_hash: m.measurementHash, instrument: m.instrument, config: m.config });
    await upsertMany(db, d, T.measurementDefinitions, full.map(definitionRow));
    // A bare definition never replaces a full one.
    await upsertMany(db, d, T.measurementDefinitions, bare.map(definitionRow), true);
    await upsertMany(
      db,
      d,
      T.metricDefinitions,
      scoring.metrics.map((m) => ({
        project,
        task: m.task,
        measurement: m.measurement,
        metric_hash: m.metricHash,
        measurement_hash: m.measurementHash,
        metric: m.metric,
        stat: m.stat,
        better: m.better,
        score_source: m.scoreSource,
      })),
    );
    await upsertMany(
      db,
      d,
      T.metricValues,
      current.flatMap((r) =>
        r.values.map((v) => ({
          container_run_id: r.containerRunId,
          pass: r.pass,
          measurement: v.measurement,
          metric_hash: v.metricHash,
          metric: v.metric,
          scored_at: r.scoredAt,
          outcome: v.outcome,
          value: v.value,
          message: v.message,
        })),
      ),
    );
    for (const [metricsHash, runs] of Map.groupBy(current, (r) => r.metricsHash)) {
      for (let start = 0; start < runs.length; start += ROWS_PER_STATEMENT) {
        const chunk = runs.slice(start, start + ROWS_PER_STATEMENT);
        await db.run(`UPDATE ${name(d, T.containerRuns)} SET metrics_hash = ? WHERE project = ? AND container_run_id IN (${chunk.map(() => "?").join(", ")})`, [
          metricsHash,
          project,
          ...chunk.map((r) => r.containerRunId),
        ]);
      }
    }
  };

  /** The current scores of the runs whose `column` is `value`: see RunDataStore's scoresOf. */
  const scoresWhere = async (db: Db, column: "execution_id" | "task", value: string): Promise<RunScores[]> => {
    const runs = (await db.all(
      T.containerRuns,
      `SELECT container_run_id, measured_pass, metrics_hash FROM ${name(d, T.containerRuns)} WHERE ${column} = ? AND ${ofProject()} AND metrics_hash IS NOT NULL ORDER BY execution_id DESC, permutation, iteration`,
      [value, projectParam(d)],
    )) as Pick<ContainerRunRow, "container_run_id" | "measured_pass" | "metrics_hash">[];
    if (runs.length === 0) return [];
    const values = (await db.all(
      T.metricValues,
      `SELECT v.container_run_id, v.pass, v.measurement, v.metric_hash, v.metric, v.scored_at, v.outcome, v.value, v.message
       FROM ${name(d, T.metricValues)} v JOIN ${name(d, T.containerRuns)} r ON r.container_run_id = v.container_run_id AND r.measured_pass = v.pass
       WHERE r.${column} = ? AND ${ofProject("r.project")} ORDER BY v.measurement, v.metric`,
      [value, projectParam(d)],
    )) as MetricValueRow[];
    const byRun = Map.groupBy(values, (v) => v.container_run_id);
    return runs.flatMap((run) => {
      const ofRun = byRun.get(run.container_run_id) ?? [];
      // Its last scoring's: each scoring writes all its values at one time.
      const scoredAt = ofRun.map((v) => v.scored_at).reduce<string | undefined>((a, b) => (a === undefined || b > a ? b : a), undefined);
      if (scoredAt === undefined) return [];
      return [
        {
          containerRunId: run.container_run_id,
          pass: run.measured_pass!,
          metricsHash: run.metrics_hash!,
          scoredAt,
          values: ofRun
            .filter((v) => v.scored_at === scoredAt)
            .map((v) => ({
              measurement: v.measurement,
              metric: v.metric,
              metricHash: v.metric_hash,
              outcome: v.outcome,
              ...(v.value === null ? {} : { value: v.value }),
              ...(v.message === null ? {} : { message: v.message }),
            })),
        },
      ];
    });
  };

  /** See RunDataStore's scoresOf. */
  const scoresOf = (db: Db, executionId: string) => scoresWhere(db, "execution_id", executionId);

  /** See RunDataStore's comparisonOf. */
  const comparisonOf = async (db: Db, task: string, metricsHash?: string): Promise<TaskComparison> => {
    // Independent reads, at once: each is a round trip to a remote Postgres.
    const [runs, [taskRow], harnesses] = (await Promise.all([
      db.all(T.containerRuns, `SELECT execution_id, metrics_hash FROM ${name(d, T.containerRuns)} WHERE task = ? AND ${ofProject()} AND metrics_hash IS NOT NULL`, [task, projectParam(d)]),
      db.all(T.tasks, `SELECT description FROM ${name(d, T.tasks)} WHERE task = ? AND ${ofProject()}`, [task, projectParam(d)]),
      db.all(
        T.harnesses,
        `SELECT harness, max(collectors_version) AS collectors_version FROM ${name(d, T.harnesses)} WHERE collectors_version IS NOT NULL AND ${ofProject()} GROUP BY harness ORDER BY harness`,
        [projectParam(d)],
      ),
    ])) as [{ execution_id: string; metrics_hash: string }[], { description: string | null }[], { harness: string; collectors_version: number }[]];
    const groups = metricsGroups(runs.map((r) => ({ executionId: r.execution_id, metricsHash: r.metrics_hash })));
    const shown = shownGroup(groups, metricsHash);
    const definitions =
      shown === undefined
        ? []
        : ((await db.all(
            T.metricDefinitions,
            `SELECT DISTINCT m.task, m.measurement, m.metric_hash, m.measurement_hash, m.metric, m.stat, m.better, m.score_source FROM ${name(d, T.metricDefinitions)} m
             JOIN ${name(d, T.metricValues)} v ON v.measurement = m.measurement AND v.metric_hash = m.metric_hash
             JOIN ${name(d, T.containerRuns)} r ON r.container_run_id = v.container_run_id AND r.measured_pass = v.pass AND r.project = m.project
             WHERE m.task = ? AND r.task = ? AND r.metrics_hash = ? AND ${ofProject("m.project")}`,
            [task, task, shown, projectParam(d)],
          )) as { task: string; measurement: string; metric_hash: string; measurement_hash: string; metric: string; stat: string; better: string | null; score_source: string | null }[]);
    const metrics = definitions.map(
      (m): MetricDefinition => ({
        task: m.task,
        measurement: m.measurement,
        metric: m.metric,
        metricHash: m.metric_hash,
        measurementHash: m.measurement_hash,
        stat: m.stat,
        ...(m.better === null ? {} : { better: m.better as "higher" | "lower" }),
        scoreSource: m.score_source ?? "",
      }),
    );
    const description = taskRow?.description ?? undefined;
    return {
      task,
      ...(description === undefined || description === null ? {} : { description }),
      groups,
      ...(shown === undefined ? {} : { shown }),
      metrics: sortedMetrics(metrics),
      collectorsVersions: Object.fromEntries(harnesses.map((h) => [h.harness, Number(h.collectors_version)])),
    };
  };

  return {
    recordScores,
    scoresOf,
    scoresOfTask: (db: Db, task: string) => scoresWhere(db, "task", task),
    runsOfTask,
    comparisonOf,
    async recordExecution(db: Db, record: Parameters<RunDataStore["recordExecution"]>[0]) {
      const project = writable(d);
      await upsert(db, d, T.tasks, { project, task: record.task }, true);
      await upsert(db, d, T.executions, { ...executionRow(record), project });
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
    async listProjects(db: Db) {
      const rows = await db.all(T.executions, `SELECT DISTINCT project FROM ${name(d, T.executions)} ORDER BY project`, []);
      return rows.map((row) => String(row.project));
    },
    async listExecutions(db: Db) {
      // ULIDs sort by time.
      const rows = await db.all(T.executions, `${selectFrom(d, T.executions)} WHERE ${ofProject()} ORDER BY execution_id DESC`, [projectParam(d)]);
      return (rows as ExecutionRow[]).map(executionFromRow);
    },
    async getExecution(db: Db, executionId: string) {
      const [row] = await db.all(T.executions, `${selectFrom(d, T.executions)} WHERE execution_id = ? AND ${ofProject()}`, [executionId, projectParam(d)]);
      return row === undefined ? undefined : executionFromRow(row as ExecutionRow);
    },
    async executionsPage(db: Db, query: Parameters<RunDataStore["executionsPage"]>[0]) {
      const where = `WHERE ${ofProject()}${query.task === undefined ? "" : " AND task = ?"}`;
      const params = query.task === undefined ? [projectParam(d)] : [projectParam(d), query.task];
      const [counted] = await db.all(T.executions, `SELECT count(*) AS total FROM ${name(d, T.executions)} ${where}`, params);
      const total = Number(counted!.total);
      const rows = await db.all(T.executions, `${selectFrom(d, T.executions)} ${where} ORDER BY execution_id DESC LIMIT ? OFFSET ?`, [...params, query.limit, query.offset]);
      const saved = await savedTotals(db, (rows as ExecutionRow[]).map((row) => row.execution_id));
      const items = [];
      // A finished execution's totals were saved with its summary: only one still running counts its runs.
      for (const row of rows as ExecutionRow[]) items.push({ ...executionFromRow(row), totals: saved.get(row.execution_id) ?? runTotals(await runsOf(db, row.execution_id)) });
      return { items, total };
    },
    async markPurged(db: Db, ...[executionId, purge, only]: Parameters<RunDataStore["markPostrunsPurged"]>) {
      writable(d);
      // Only this project's: another's execution has no runs here.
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
  all: async (table, query, params) => (db.query(query).all(...(params as never[])) as Row[]).map((row) => T.decode(table, row)),
  run: async (query, params) => void db.query(query).run(...(params as never[])),
});

/**
 * Whether the SQLite file at `path` is a store at a version other than this thunderjar's: older, to
 * be migrated, or newer, to be refused as migrating it does. False if it isn't a store.
 */
function needsMigrating(path: string): boolean {
  let db: Database | undefined;
  try {
    db = new Database(path, { readonly: true });
    const found = db.query("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name = ?").get(MIGRATIONS_TABLE) as { n: number };
    return found.n > 0 && sqliteVersion(db) !== LATEST_VERSION;
  } catch {
    return false;
  } finally {
    db?.close();
  }
}

/** The version from which a SQLite file is in the relational format: older ones are deleted. */
export const SQLITE_RELATIONAL_VERSION = 4;

/**
 * Whether the file at `path` is a store written before SQLITE_RELATIONAL_VERSION: it has the record
 * tables, or a record of migrations, but not that version. False for a file that isn't SQLite, or
 * has no tables, so it's left to fail as not a store.
 */
function isOldStore(path: string): boolean {
  let db: Database | undefined;
  try {
    db = new Database(path, { readonly: true });
    const tables = (db.query("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((t) => t.name);
    if (tables.includes(MIGRATIONS_TABLE)) {
      const { version } = db.query(`SELECT coalesce(max(id), 0) AS version FROM ${MIGRATIONS_TABLE}`).get() as { version: number };
      return version < SQLITE_RELATIONAL_VERSION;
    }
    return tables.includes("executions") || tables.includes("container_runs");
  } catch {
    return false;
  } finally {
    db?.close();
  }
}

export type SqliteStoreOptions = {
  /** Told the path of an old store's file once it has deleted it. */
  onDeleted?: (path: string) => void;
  /**
   * The project whose runs it reads and writes. Absent, it reads every project's, and refuses to
   * write. Rows recorded before projects become its project's as the file is migrated.
   */
  project?: string;
};

/** The SQLite file `db`'s version: its last migration's id. */
const sqliteVersion = (db: Database) =>
  (db.query(`SELECT coalesce(max(id), 0) AS version FROM ${MIGRATIONS_TABLE}`).get() as { version: number }).version;

/**
 * Gives `from`'s rows in the tables that have a project to `to`, in Postgres's `schema` (already
 * quoted) or a SQLite file. Throws, changing nothing, if `to` has executions already.
 */
export async function renameProject(db: Db, d: { dialect: T.Dialect; schema?: string }, from: string, to: string): Promise<{ executions: number }> {
  const [taken] = await db.all(T.executions, `SELECT count(*) AS n FROM ${T.tableName(T.executions, d.dialect, d.schema)} WHERE project = ?`, [to]);
  if (Number(taken!.n) > 0 && from !== to) throw new Error(`Project ${JSON.stringify(to)} has executions already: it can't take ${JSON.stringify(from)}'s.`);
  const [moved] = await db.all(T.executions, `SELECT count(*) AS n FROM ${T.tableName(T.executions, d.dialect, d.schema)} WHERE project = ?`, [from]);
  if (from !== to) for (const table of T.PROJECT_TABLES) await db.run(`UPDATE ${T.tableName(table, d.dialect, d.schema)} SET project = ? WHERE project = ?`, [to, from]);
  return { executions: Number(moved!.n) };
}

/**
 * The relational store in the SQLite file at `path`. Reading a missing file is an empty store, and
 * doesn't create it; the first write creates it, and its folder, and migrates it. A file written
 * before the relational tables is deleted, on first use, and `onDeleted` told: local stores start
 * clean. Throws a RunDataStoreError for a file that isn't a store.
 */
export function relationalSqliteStore(path: string, { onDeleted, project }: SqliteStoreOptions = {}): RunDataStore {
  const d: Dialect = { dialect: "sqlite", project, label: path };
  let checkedOld: Promise<void> | undefined;
  /** Deletes the file, and SQLite's files beside it, if it's an old store. Once. */
  const deleteOld = () =>
    (checkedOld ??= (async () => {
      if (!(await Bun.file(path).exists()) || !isOldStore(path)) return;
      for (const file of [path, `${path}-wal`, `${path}-shm`, `${path}-journal`]) if (await Bun.file(file).exists()) await Bun.file(file).delete();
      onDeleted?.(path);
    })());
  let writer: Database | undefined;
  // One transaction at a time on the one connection: calls that overlap wait their turn.
  let queue: Promise<unknown> = Promise.resolve();

  const fail = (error: unknown): never => {
    throw error instanceof RunDataStoreError ? error : new RunDataStoreError(path, error instanceof Error ? error.message : String(error));
  };

  const forWriting = async (): Promise<Database> => {
    if (writer) return writer;
    await deleteOld();
    await Bun.$`mkdir -p ${path.slice(0, path.lastIndexOf("/")) || "/"}`.quiet();
    try {
      const db = new Database(path, { create: true });
      migrateSqlite(db);
      // A file is one project's: rows recorded before projects, DEFAULT_PROJECT's, are its.
      if (project !== undefined && project !== DEFAULT_PROJECT) {
        db.transaction(() => {
          for (const table of T.PROJECT_TABLES) db.query(`UPDATE ${table.name} SET project = ? WHERE project = ?`).run(project, DEFAULT_PROJECT);
        }).immediate();
      }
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

  /**
   * Runs `read`, or gives `empty` if there's no file yet, which it never creates. A file a migration
   * behind is migrated first, so reads see the tables as this thunderjar has them.
   */
  const read = async <R>(read: (db: Db) => Promise<R>, empty: R): Promise<R> => {
    await deleteOld();
    if (!writer && !(await Bun.file(path).exists())) return empty;
    if (!writer && needsMigrating(path)) await queue.then(forWriting);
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

  /** The store of `of`'s runs, on the same file and connection. */
  const storeOf = (of: string | undefined): RunDataStore => {
    const ops = operations({ ...d, project: of }, "execution_summaries");
    return {
      recordExecution: (record) => write((db) => ops.recordExecution(db, record)),
      recordContainerRun: (record) => write((db) => ops.writeRun(db, record)),
      recordSummary: (executionId, saved) => write((db) => ops.recordSummary(db, executionId, saved)),
      listProjects: () => read((db) => ops.listProjects(db), []),
      forProject: (other) => storeOf(other),
      listExecutions: () => read((db) => ops.listExecutions(db), []),
      getExecution: (executionId) => read((db) => ops.getExecution(db, executionId), undefined),
      executionsPage: (query) => read((db) => ops.executionsPage(db, query), { items: [], total: 0 }),
      containerRunsOf: (executionId) => read((db) => ops.runsOf(db, executionId), []),
      containerRunsOfTask: (task) => read((db) => ops.runsOfTask(db, task), []),
      async markPostrunsPurged(executionId, purge, runs) {
        await deleteOld();
        // No file is no runs to mark: don't create one.
        if (!writer && !(await Bun.file(path).exists())) return [];
        return write((db) => ops.markPurged(db, executionId, purge, runs));
      },
      async recordScores(scoring) {
        await deleteOld();
        // No file is no runs to score: don't create one.
        if (!writer && !(await Bun.file(path).exists())) return;
        return write((db) => ops.recordScores(db, scoring));
      },
      scoresOf: (executionId) => read((db) => ops.scoresOf(db, executionId), []),
      scoresOfTask: (task) => read((db) => ops.scoresOfTask(db, task), []),
      comparisonOf: (task, metricsHash) => read((db) => ops.comparisonOf(db, task, metricsHash), { task, groups: [], metrics: [], collectorsVersions: {} }),
      async check() {
        await read((db) => db.all(T.executions, `SELECT 1 AS one FROM ${T.executions.name} LIMIT 1`, []), []);
      },
    };
  };
  return storeOf(project);
}

/** `sql`, or a transaction of it, as a Db. */
export const postgresDb = (sql: SQL | TransactionSQL): Db => {
  // `?` to `$1`, `$2`, …: no statement here has a `?` of its own.
  const numbered = (query: string) => {
    let n = 0;
    return query.replaceAll("?", () => `$${++n}`);
  };
  return {
    all: async (table, query, params) => ((await sql.unsafe(numbered(query), params)) as Row[]).map((row) => T.decode(table, row)),
    run: async (query, params) => void (await sql.unsafe(numbered(query), params)),
  };
};

/**
 * Gives `from`'s rows to `to` in Postgres at `url`, in `schema`: what `db migrate --rename-project`
 * does, in one transaction. Throws, changing nothing, if `to` has executions already.
 */
export async function renamePostgresProject(url: string, schema: string, from: string, to: string): Promise<{ executions: number }> {
  const sql = new SQL(url, { max: 1 });
  try {
    return await sql.begin((tx) => renameProject(postgresDb(tx), { dialect: "postgres", schema: `"${schema.replaceAll('"', '""')}"` }, from, to));
  } finally {
    await sql.close();
  }
}

/**
 * The relational store in Postgres at `url`, named `label` in errors, in `schema` or else the
 * connection's search_path. Like postgresStore, it never creates or changes its tables: `db
 * migrate` does, and it checks they're up to date.
 */
export function relationalPostgresStore(url: string, label: string, options: PostgresStoreOptions = {}): RunDataStore {
  // A short idle timeout, so a command's process can exit once its queries are done.
  const sql = new SQL(url, { max: 4, idleTimeout: 1 });
  const d: Dialect = { dialect: "postgres", schema: options.schema, project: options.project, label };
  const run = postgresRunner(sql, label, options);
  const write = <R>(write: (db: Db) => Promise<R>) => run(() => sql.begin((tx) => write(postgresDb(tx))) as Promise<R>);
  const read = <R>(read: (db: Db) => Promise<R>) => run(() => read(postgresDb(sql)));

  /** The store of `of`'s runs, on the same connections. */
  const storeOf = (of: string | undefined): RunDataStore => {
    const ops = operations({ ...d, project: of }, options.schema === undefined ? "thunderjar_execution_summaries" : `${options.schema}.thunderjar_execution_summaries`);
    return {
      recordExecution: (record) => write((db) => ops.recordExecution(db, record)),
      recordContainerRun: (record) => write((db) => ops.writeRun(db, record)),
      recordSummary: (executionId, saved) => write((db) => ops.recordSummary(db, executionId, saved)),
      listProjects: () => read((db) => ops.listProjects(db)),
      forProject: (other) => storeOf(other),
      listExecutions: () => read((db) => ops.listExecutions(db)),
      getExecution: (executionId) => read((db) => ops.getExecution(db, executionId)),
      // One transaction, so its count and its page agree.
      executionsPage: (query) => write((db) => ops.executionsPage(db, query)),
      containerRunsOf: (executionId) => read((db) => ops.runsOf(db, executionId)),
      containerRunsOfTask: (task) => read((db) => ops.runsOfTask(db, task)),
      markPostrunsPurged: (executionId, purge, runs) =>
        write(async (db) => {
          // Locked, so a run recorded meanwhile isn't overwritten.
          await db.run(`SELECT 1 FROM ${name(d, T.containerRuns)} WHERE execution_id = ? FOR UPDATE`, [executionId]);
          return ops.markPurged(db, executionId, purge, runs);
        }),
      recordScores: (scoring) => write((db) => ops.recordScores(db, scoring)),
      scoresOf: (executionId) => read((db) => ops.scoresOf(db, executionId)),
      scoresOfTask: (task) => read((db) => ops.scoresOfTask(db, task)),
      comparisonOf: (task, metricsHash) => read((db) => ops.comparisonOf(db, task, metricsHash)),
      check: () => run(async () => {}),
    };
  };
  return storeOf(options.project);
}
