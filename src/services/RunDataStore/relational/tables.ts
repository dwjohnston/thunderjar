// The relational store's tables, as one description both SQLite and Postgres are built from: by
// migration 3 (migrations.ts), and by the store's reads and writes (relationalStore.ts).
//
// Migration 3 creates them as migration 3 released them, the `AT_MIGRATION_3` list; later
// migrations alter them into what's described here. Before a later migration alters a table, add
// its shape before that change to `AT_MIGRATION_3`, so migration 3 keeps creating what it created
// when released. Migration 6 added `project` to six of them.
//
// Two names are taken by the record tables they replace, so they're `_v2` until those are dropped.
// Postgres's names are prefixed `thunderjar_`, as the record tables' are.
//
//   tasks                    a task, and its description
//   harnesses                a harness, and the highest collectors version seen of it
//   executions_v2            an execution of a test case
//   permutations             a permutation of an execution: its hash and harness model
//   permutation_parameters   a permutation's parameter on each axis
//   container_runs_v2        one iteration of a permutation, without its bulky text
//   turns                    a container run's turn: result file, stderr and reply
//   token_costs              a container run's tokens and cost, per model
//   measures                 a measurement of a container run, per pass
//   measurement_definitions  a measurement, by task, name and measurement hash
//   metric_definitions       a metric, by task, measurement and metric hash
//   metric_values            a measure's score, per metric hash
//
// Every project in one database is kept apart by `project`: on the tables keyed by a name, and on
// executions and container runs. The rest hang off a container run or execution ID, a ULID, so
// they belong to one project already.

/** How a column is stored: `json` is JSONB in Postgres, and text in SQLite. */
export type ColumnType = "text" | "int" | "bigint" | "real" | "json";

export type Table = {
  name: string;
  /** Each column, by name, and its type; `!` after the type is NOT NULL. */
  columns: Record<string, `${ColumnType}` | `${ColumnType}!`>;
  primaryKey: string[];
  unique?: string[][];
  indexes?: string[][];
};

const table = (t: Table) => t;

const tasksAtMigration3 = table({
  name: "tasks",
  columns: { task: "text!", description: "text" },
  primaryKey: ["task"],
});

const harnessesAtMigration3 = table({
  name: "harnesses",
  columns: { harness: "text!", collectors_version: "int" },
  primaryKey: ["harness"],
});

const executionsAtMigration3 = table({
  name: "executions_v2",
  columns: {
    execution_id: "text!",
    test_case: "text!",
    task: "text!",
    status: "text!",
    // ISO timestamps, as recorded.
    started_at: "text!",
    finished_at: "text",
    // The size of each axis, in AXES order.
    shape: "json!",
    permutations: "int!",
    iterations: "int!",
    overrides: "json",
  },
  primaryKey: ["execution_id"],
  indexes: [["task"], ["test_case"]],
});

export const permutations = table({
  name: "permutations",
  columns: {
    execution_id: "text!",
    permutation: "int!",
    permutation_hash: "text!",
    harness: "text!",
    harness_version: "text!",
    model_id: "text!",
    // The model's name, in runs recorded before pairs named model IDs.
    model: "text",
  },
  primaryKey: ["execution_id", "permutation"],
  indexes: [["permutation_hash"]],
});

export const permutationParameters = table({
  name: "permutation_parameters",
  columns: { execution_id: "text!", permutation: "int!", axis: "text!", name: "text!", parameter_hash: "text!", resolved: "json" },
  primaryKey: ["execution_id", "permutation", "axis"],
  indexes: [["axis", "parameter_hash"]],
});

const containerRunsAtMigration3 = table({
  name: "container_runs_v2",
  columns: {
    // `<execution id>-h<abbreviated permutation hash>-i<iteration>`, as checkout.ts's containerRunId.
    container_run_id: "text!",
    execution_id: "text!",
    permutation: "int!",
    iteration: "int!",
    test_case: "text!",
    task: "text!",
    // ISO timestamp of when the agent started.
    ran_at: "text!",
    // Epoch ms, as run.json records them.
    started_at: "bigint!",
    finished_at: "bigint!",
    exit_code: "int",
    // exited, timedOut, failedToStart, abandonedBeforeStart or abandonedRunning.
    ended: "text!",
    timeout_seconds: "int",
    session_id: "text",
    // collected, or why not: absent, unparseable or notReported. Null if never collected.
    token_costs_outcome: "text",
    api_duration_ms: "bigint",
    // The pass whose measures are its current ones. Null until it's measured.
    measured_pass: "int",
    // Its complete metrics hash, once it's scored.
    metrics_hash: "text",
    postrun_image: "text!",
    purged_at: "text",
    // daemon, imageStore or both.
    purged_from: "text",
    purge_reason: "text",
    // Display-only data: env, secrets found, why it failed to start, and what's needed to give its record back as it was.
    detail: "json!",
  },
  primaryKey: ["container_run_id"],
  unique: [["execution_id", "permutation", "iteration"]],
  indexes: [["task"], ["metrics_hash"]],
});

export const turns = table({
  name: "turns",
  columns: {
    container_run_id: "text!",
    turn: "int!",
    // Epoch ms; null for a single prompt's turn, whose times are its container run's.
    started_at: "bigint",
    finished_at: "bigint",
    exit_code: "int",
    harness_result: "text",
    harness_stderr: "text",
    reply: "json",
  },
  primaryKey: ["container_run_id", "turn"],
});

export const tokenCosts = table({
  name: "token_costs",
  columns: {
    container_run_id: "text!",
    model: "text!",
    // Its place in the harness's list, counting from 0.
    ordinal: "int!",
    input_tokens: "bigint!",
    output_tokens: "bigint!",
    cache_creation_tokens: "bigint!",
    cache_read_tokens: "bigint!",
    cost_usd: "real",
    cost_basis: "text",
  },
  primaryKey: ["container_run_id", "model"],
});

export const measures = table({
  name: "measures",
  columns: {
    container_run_id: "text!",
    // Counts from 1: run takes pass 1, each remeasure the next.
    pass: "int!",
    measurement: "text!",
    measurement_hash: "text!",
    // Of the harness whose collectors it read. Null if unknown.
    collectors_version: "int",
    instrument: "text!",
    measured_at: "text!",
    // measured, skipped or erroredWhileMeasuring.
    outcome: "text!",
    data: "json",
    // The skip reason, or the error.
    message: "text",
  },
  primaryKey: ["container_run_id", "pass", "measurement"],
  indexes: [["measurement_hash"]],
});

const measurementDefinitionsAtMigration3 = table({
  name: "measurement_definitions",
  columns: { task: "text!", measurement: "text!", measurement_hash: "text!", instrument: "text!", config: "json", description: "text" },
  primaryKey: ["task", "measurement", "measurement_hash"],
});

const metricDefinitionsAtMigration3 = table({
  name: "metric_definitions",
  columns: {
    task: "text!",
    measurement: "text!",
    metric_hash: "text!",
    measurement_hash: "text!",
    metric: "text!",
    stat: "text",
    better: "text",
    score_source: "text",
    description: "text",
  },
  primaryKey: ["task", "measurement", "metric_hash"],
});

export const metricValues = table({
  name: "metric_values",
  columns: {
    container_run_id: "text!",
    pass: "int!",
    measurement: "text!",
    metric_hash: "text!",
    metric: "text!",
    scored_at: "text!",
    // scored, notApplicable or errored.
    outcome: "text!",
    // Booleans as 0 and 1.
    value: "real",
    message: "text",
  },
  primaryKey: ["container_run_id", "pass", "measurement", "metric_hash"],
  indexes: [["metric_hash"]],
});

/**
 * `t` with a `project` column, first: in its primary key if `keyed`, to keep two projects' names
 * apart, or else indexed.
 */
const withProject = (t: Table, keyed: boolean): Table => ({
  ...t,
  columns: { project: "text!", ...t.columns },
  primaryKey: keyed ? ["project", ...t.primaryKey] : t.primaryKey,
  ...(keyed ? {} : { indexes: [["project"], ...(t.indexes ?? [])] }),
});

export const tasks = withProject(tasksAtMigration3, true);
export const harnesses = withProject(harnessesAtMigration3, true);
export const executions = withProject(executionsAtMigration3, false);
export const containerRuns = withProject(containerRunsAtMigration3, false);
export const measurementDefinitions = withProject(measurementDefinitionsAtMigration3, true);
export const metricDefinitions = withProject(metricDefinitionsAtMigration3, true);

/** The tables migration 6 gave a `project` column. */
export const PROJECT_TABLES: readonly Table[] = [tasks, harnesses, executions, containerRuns, measurementDefinitions, metricDefinitions];

/**
 * Every table as migration 3 created it, in the order it did, before migration 6 added
 * `project`. Migration 3, and migration 4's backfill, use these. Never change them.
 */
export const AT_MIGRATION_3 = {
  tasks: tasksAtMigration3,
  harnesses: harnessesAtMigration3,
  executions: executionsAtMigration3,
  containerRuns: containerRunsAtMigration3,
  all: [
    tasksAtMigration3,
    harnessesAtMigration3,
    executionsAtMigration3,
    permutations,
    permutationParameters,
    containerRunsAtMigration3,
    turns,
    tokenCosts,
    measures,
    measurementDefinitionsAtMigration3,
    metricDefinitionsAtMigration3,
    metricValues,
  ] as readonly Table[],
};

/** Every table, in the order they're created. */
export const TABLES: readonly Table[] = [
  tasks,
  harnesses,
  executions,
  permutations,
  permutationParameters,
  containerRuns,
  turns,
  tokenCosts,
  measures,
  measurementDefinitions,
  metricDefinitions,
  metricValues,
];

export type Dialect = "sqlite" | "postgres";

const SQL_TYPES: Record<Dialect, Record<ColumnType, string>> = {
  sqlite: { text: "TEXT", int: "INTEGER", bigint: "INTEGER", real: "REAL", json: "TEXT" },
  postgres: { text: "TEXT", int: "INTEGER", bigint: "BIGINT", real: "DOUBLE PRECISION", json: "JSONB" },
};

/** A column's type, without its `!`. */
export const typeOf = (t: Table, column: string) => t.columns[column]!.replace("!", "") as ColumnType;

/** `t`'s name in `dialect`, in `schema` if given (already quoted): Postgres's prefixed `thunderjar_`. */
export const tableName = (t: Table, dialect: Dialect, schema?: string) =>
  dialect === "sqlite" ? t.name : `${schema === undefined ? "" : `${schema}.`}thunderjar_${t.name}`;

/** The statements that create `t`, and its indexes. */
export function createStatements(t: Table, dialect: Dialect, schema?: string): string[] {
  const name = tableName(t, dialect, schema);
  const columns = Object.entries(t.columns).map(([column, type]) => {
    const notNull = type.endsWith("!");
    return `${column} ${SQL_TYPES[dialect][type.replace("!", "") as ColumnType]}${notNull ? " NOT NULL" : ""}`;
  });
  const keys = [`PRIMARY KEY (${t.primaryKey.join(", ")})`, ...(t.unique ?? []).map((u) => `UNIQUE (${u.join(", ")})`)];
  // An index is created in its table's schema, so its name is never qualified.
  const bare = dialect === "sqlite" ? t.name : `thunderjar_${t.name}`;
  return [
    `CREATE TABLE ${name} (${[...columns, ...keys].join(", ")})`,
    ...(t.indexes ?? []).map((index) => `CREATE INDEX ${bare}_${index.join("_")} ON ${name} (${index.join(", ")})`),
  ];
}

/** A row of any table, by column. */
export type Row = Record<string, unknown>;

/** A row as it's read: JSON parsed, SQL's NULL in JSON undefined, and Postgres's BIGINTs numbers. */
export function decode(table: Table, row: Row): Row {
  return Object.fromEntries(
    Object.entries(row).map(([column, value]) => {
      // A column of no table, e.g. a count, as it came.
      if (!(column in table.columns)) return [column, value];
      const type = typeOf(table, column);
      if (type === "json") return [column, value === null ? undefined : JSON.parse(value as string)];
      if ((type === "bigint" || type === "real") && value !== null) return [column, Number(value)];
      return [column, value];
    }),
  );
}
