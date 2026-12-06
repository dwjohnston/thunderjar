// The run data store: what each execution did, and each of its container runs, behind a small
// interface with two implementations, named by the config's `runDataStore`:
//
//   sqliteStore    a local SQLite file, by `bun:sqlite`; by default `.thunderjar/.data/runs.sqlite`,
//                  which `init` gitignores, or `runs.sqlite` in `--data-dir`
//   postgresStore  a shared Postgres database, by `Bun.sql`, so CI and developers see the same runs;
//                  its tables are created and updated by `db migrate` (migrations.ts), never on first use
//
// Both are the relational store (relational/relationalStore.ts): one table per kind of thing, e.g.
// executions, container runs, turns, token costs and measures (relational/tables.ts), the same in
// both, made by one list of migrations (migrations.ts): SQLite's applied by the store as it first
// writes, Postgres's by `db migrate`. Records are split into rows as they're written, and put back
// together as they're read.
//
// The record tables that came before, one JSON record per execution or container run, are
// read-only since migration 4, which copied Postgres's records into the relational tables. A SQLite
// file from before it is deleted.
import type { SQL } from "bun";
import { moduleLogger } from "../../log/logger.ts";
import type { Clock } from "../Clock/Clock.ts";
import { LATEST_VERSION, MIGRATIONS_TABLE, migratePostgres } from "./migrations.ts";

export { metricsGroups, shownGroup, sortedGroups, sortedMetrics } from "./comparison.ts";

export {
  relationalPostgresStore as postgresStore,
  relationalSqliteStore as sqliteStore,
  type SqliteStoreOptions,
} from "./relational/relationalStore.ts";

const log = moduleLogger("store");

/** A matrix axis: a kind of parameter a test case lists several of. */
export type Axis = "baseImage" | "codeState" | "promptSet" | "harnessModel" | "initialPrompt";

/** What a parameter's `resolve` can return: anything JSON can hold, so it can be recorded with each run. */
export type Resolved = string | number | boolean | null | Resolved[] | { [key: string]: Resolved };

/** The agent's final reply, as its harness's `collectReply` read it from the result file, or why there's none. */
export type Reply = { outcome: "collected"; text: string } | { outcome: "unavailable"; reason: string };

/** One model's tokens, in four buckets priced differently, and its cost if the harness reports one. */
export type ModelTokenCosts = {
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheCreationTokens: number;
  cacheReadTokens: number;
  /** The harness's own estimate, never computed by Thunderjar. Absent if it reports none. */
  costUsd?: number;
  /** How far to trust `costUsd`: `unknown` when the harness's price table didn't know the model. */
  costBasis?: "list" | "managed" | "unknown";
};

/**
 * A container run's token costs, per model, or why there are none: no result file (`absent`), one
 * that couldn't be read (`unparseable`), or one that counted nothing (`notReported`).
 */
export type TokenCosts =
  | { outcome: "collected"; models: ModelTokenCosts[]; /** Time spent waiting on the model, if the harness reports it. */ apiDurationMs?: number }
  | { outcome: "unavailable"; reason: "absent" | "unparseable" | "notReported" };

/** The lists of parameter names, and the iterations, an execution was given in place of its test case's own. */
export type RecordedOverrides = Partial<Record<Axis, string[]>> & { iterations?: number };

/** `clean` is how many runs ended cleanly; summaries saved before it was counted lack it. */
export type RunTotals = { runs: number; clean?: number; tokens?: number; withTokens: number; costUsd?: number; withCost: number };

/**
 * Adds up container runs' totals. The store is given it, and calls it for an execution with no
 * saved summary: what counts as a run's tokens, its cost, or a clean end is not the store's to decide.
 */
export type TotalsOf = (runs: ContainerRunRecord[]) => RunTotals;

/** `running` until its last container run finishes, or if it was interrupted. */
export type ExecutionStatus = "running" | "complete" | "failed";

/** One execution of a test case. */
export type ExecutionRecord = {
  /** A ULID. */
  executionId: string;
  testCase: string;
  task: string;
  /** ISO timestamp of when it started running, once its prerun images were built. */
  startedAt: string;
  /** ISO timestamp of when it ended; absent while it's running. */
  finishedAt?: string;
  /** `failed` if any container run's agent exited non-zero, or the execution stopped on an error. */
  status: ExecutionStatus;
  matrix: {
    /** The size of each axis, in AXES order. */
    shape: number[];
    permutations: number;
    iterations: number;
  };
  /**
   * The lists, and iterations, given on the command line in place of the test case's own, so it
   * wasn't the test case as written. Absent if none were, and from executions recorded before they could be.
   */
  overrides?: RecordedOverrides;
};

/** How the agent ran, from the run script's /thunderjar/run.json. */
export type Execution = {
  /** Epoch ms, harness start. */
  startedAt: number;
  /** Epoch ms, harness exit, or when it was killed if it timed out. */
  finishedAt: number;
  /** Null if it never exited: it timed out, and was killed. */
  exitCode: number | null;
  /** Whether it was still running after `timeoutSeconds`, and was killed. Absent from runs recorded before timeouts were. */
  timedOut?: boolean;
  /** Its initial prompt's limit, in seconds. Absent from runs recorded before timeouts were. */
  timeoutSeconds?: number;
  /**
   * Why its container never started, if it didn't: then the agent never ran, `startedAt` and
   * `finishedAt` are when Thunderjar started `docker run` and gave up on it, and its exit code is null.
   */
  failedToStart?: string;
  /**
   * Whether Ctrl+C abandoned it: `beforeStart`, its container never started, or `running`, its
   * container was removed before it was committed. Either way there's no postrun image, its exit
   * code is null, and `startedAt` and `finishedAt` are when Thunderjar started it, or would have,
   * and when it gave up on it. Absent from runs that weren't, and from runs recorded before runs could be.
   */
  abandoned?: "beforeStart" | "running";
  /**
   * How each turn ran, of an initial prompt of several turns: those that ran, which stop at the
   * first that exited non-zero. Absent for a single prompt.
   */
  turns?: { startedAt: number; finishedAt: number; exitCode: number }[];
};

/** A MeasurementResult as the store keeps it: an error by its message. */
export type RecordedOutcome =
  | { outcome: "measured"; data: unknown }
  | { outcome: "skipped"; reason?: string }
  | { outcome: "erroredWhileMeasuring"; error: { message: string } };

/** One measure of a container run. */
export type RecordedMeasure = {
  instrument: string;
  /** Of the measurement that took it; a measure whose hash differs from its measurement's now is stale. */
  contentHash: string;
  /** ISO timestamp of when it was taken, not of when the container run ran. */
  measuredAt: string;
  outcome: RecordedOutcome;
  /**
   * The `collectorsVersion` of the harness whose collectors its pass could read, when it was taken.
   * Absent if the harness declares none, and from measures recorded before versions were.
   */
  collectorsVersion?: number;
};

/** One container run: one iteration of one permutation. */
export type ContainerRunRecord = {
  executionId: string;
  testCase: string;
  task: string;
  /** The permutation's place in the matrix, counting from 1. */
  permutation: number;
  /** Full and untruncated; the copy in the prerun image's tag is abbreviated. */
  permutationHash: string;
  /** Counts from 1. */
  iteration: number;
  /** So the artifact is reachable from the record. */
  postrunImage: string;
  /** ISO timestamp of when the agent started. */
  ranAt: string;
  /**
   * Each parameter, by name and parameter hash, and, for one with a `resolve`, what it resolved
   * to for this run's execution.
   */
  parameters: Record<Axis, { name: string; parameterHash: string; resolved?: Resolved }>;
  /**
   * Its harness folder, the version that harness pins, and the model ID it was given. `model` is
   * the model's name in runs recorded before pairs named model IDs, `<harness>@<version>/<model>`.
   */
  harnessModel: { harness: string; version: string; modelId: string; model?: string };
  /** Its test case's `env`, the variables its agent container was given, with their values. Absent if it gave none, and from runs recorded before test cases could. */
  env?: Record<string, string>;
  /** The names of its test case's `secretEnv`, never their values. Absent if it gave none, and from runs recorded before test cases could. */
  secretEnv?: string[];
  /**
   * The names of the variables its harness's `requiredEnv` gave its agent, never their values: of
   * a `{ oneOf }`, the one that was set, e.g. whether it ran on a subscription token or an API key.
   * Absent if it gave none, and from runs recorded before they were.
   */
  harnessEnv?: string[];
  execution: Execution;
  /** The text of the result file the harness's `cli` left, or null if it left none. */
  harnessResult: string | null;
  /**
   * The tail of the run script's stderr, or null if it left none: it never ran. Absent from runs
   * recorded before stderr was.
   */
  harnessStderr?: string | null;
  /** The agent's final reply, read from the result file by its harness's `collectReply`, or why there's none. Absent from runs recorded before replies were. */
  reply?: Reply;
  /**
   * Its tokens and cost per model, read from its result files by its harness's
   * `collectTokenCosts`, summed across turns, or why there are none. Absent from runs recorded
   * before token costs were.
   */
  tokenCosts?: TokenCosts;
  /** The session ID its turns shared. Absent from runs recorded before sessions were. */
  sessionId?: string;
  /**
   * Each turn's result file, stderr and reply, of an initial prompt of several turns.
   * `harnessResult`, `harnessStderr` and `reply` are its last turn's. Absent for a single prompt.
   */
  turns?: { harnessResult: string | null; harnessStderr?: string | null; reply: Reply }[];
  /** The run's measures, by measurement name. Empty until it has been measured. */
  result: Record<string, RecordedMeasure>;
  /**
   * Its measures before each `remeasure`, oldest first: `result` is always the latest. Absent if it
   * was never remeasured.
   */
  earlierResults?: Record<string, RecordedMeasure>[];
  /**
   * That its postrun image was deleted, so `postrunImage` names an image that may no longer exist.
   * Its measures stay valid; they just can't be retaken. Absent if it never was.
   */
  postrunPurge?: PostrunPurge;
  /**
   * The run's secret variables whose values were found in files of its postrun image, by name,
   * never value. Absent if none was, and from runs recorded before they were looked for.
   */
  secretsFound?: FoundSecret[];
  /** Why its postrun image's files couldn't be searched for its secret values, if they couldn't: it may hold one. */
  secretSearchFailed?: string;
};

/** Where a postrun image was deleted from: the local Docker daemon, the image store's registry, or both. */
export type PurgedFrom = "daemon" | "imageStore" | "both";

/** When, and where from, a container run's postrun image was deleted, and why. */
export type PostrunPurge = {
  /** ISO timestamp of when it was deleted. */
  purgedAt: string;
  from: PurgedFrom;
  reason?: string;
};

/** A container run of an execution, by its place in the matrix. */
export type RunKey = { permutation: number; iteration: number };

/**
 * `next` marked on a run already purged as `previous`: the earlier time, every place it was
 * deleted from, and `next`'s reason, or else `previous`'s. So marking again is harmless.
 */
export function mergePurge(previous: PostrunPurge | undefined, next: PostrunPurge): PostrunPurge {
  if (previous === undefined) return next;
  const from = previous.from === next.from ? next.from : "both";
  const purgedAt = previous.purgedAt < next.purgedAt ? previous.purgedAt : next.purgedAt;
  const reason = next.reason ?? previous.reason;
  return { purgedAt, from, ...(reason === undefined ? {} : { reason }) };
}

/** `runs`, or only those `only` names if given, each marked with `purge`. */
export function markedRuns(runs: ContainerRunRecord[], purge: PostrunPurge, only?: readonly RunKey[]): ContainerRunRecord[] {
  const chosen = only === undefined ? runs : runs.filter((run) => only.some((key) => key.permutation === run.permutation && key.iteration === run.iteration));
  return chosen.map((run) => ({ ...run, postrunPurge: mergePurge(run.postrunPurge, purge) }));
}

/** A secret found in a postrun image's files: its variable's name, how many files hold it, and the first of their paths. */
export type FoundSecret = { name: string; files: number; paths: string[] };

/**
 * An execution summarised, as `view` shows it, saved so a page with no project code, e.g. one
 * reading Supabase, can show it: its measures as the task's measurements were when it was saved.
 * The store keeps `summary` as the JSON it's given, and never reads into it.
 */
export type SavedSummary = { summary: unknown; totals: RunTotals };

/** Which page of executions to read: `limit` of them from `offset`, newest first, of `task` only if given. */
export type ExecutionsPageQuery = { offset: number; limit: number; task?: string };

/** An execution with the totals of its container runs. */
export type ExecutionWithTotals = ExecutionRecord & { totals: RunTotals };

/** A page of executions, and how many match the query in all. */
export type ExecutionsPage = { items: ExecutionWithTotals[]; total: number };

/**
 * `executions`, already newest first, paged by `query`, with `runsOf` read only for the page's:
 * each one's totals are those `savedTotals` has, or else `totalsOf` its runs.
 */
export async function pageOf(
  executions: ExecutionRecord[],
  query: ExecutionsPageQuery,
  runsOf: (executionId: string) => Promise<ContainerRunRecord[]>,
  totalsOf: TotalsOf,
  savedTotals: (executionId: string) => RunTotals | undefined = () => undefined,
): Promise<ExecutionsPage> {
  const matching = query.task === undefined ? executions : executions.filter((e) => e.task === query.task);
  const items = await Promise.all(
    matching.slice(query.offset, query.offset + query.limit).map(async (e) => ({ ...e, totals: savedTotals(e.executionId) ?? totalsOf(await runsOf(e.executionId)) })),
  );
  return { items, total: matching.length };
}

/**
 * A measurement as defined when its runs were scored: by task, name and measurement hash. One with
 * no `config` is bare: of a measure taken by a measurement edited since, known by its hash and
 * instrument only. A bare definition never replaces a full one.
 */
export type MeasurementDefinition = { task: string; measurement: string; measurementHash: string; instrument: string; config?: unknown };

/** A metric as defined when its runs were scored: by task, measurement and metric hash. */
export type MetricDefinition = {
  task: string;
  measurement: string;
  metric: string;
  metricHash: string;
  measurementHash: string;
  stat: string;
  better?: "higher" | "lower";
  /** Its score function's source, or `<default score>`. */
  scoreSource: string;
};

/** One metric's score of a run's measure: a number (booleans as 1 and 0), that it doesn't apply, or why it failed. */
export type MetricValue = {
  measurement: string;
  metric: string;
  metricHash: string;
  outcome: "scored" | "notApplicable" | "errored";
  /** Present when `scored`. */
  value?: number;
  /** Why it doesn't apply, or failed, if known. */
  message?: string;
};

/** A container run's metric values, of one pass of its measures, under one complete metrics hash. */
export type RunScores = {
  containerRunId: string;
  pass: number;
  metricsHash: string;
  /** ISO timestamp of when they were scored. */
  scoredAt: string;
  values: MetricValue[];
};

/** Container runs of a task scored, and the definitions they were scored by. */
export type Scoring = {
  task: string;
  /** The task's description; left as it was if absent. */
  description?: string;
  measurements: MeasurementDefinition[];
  metrics: MetricDefinition[];
  runs: RunScores[];
};

/** A task's container runs whose current scores are under one complete metrics hash: they compare. */
export type MetricsGroup = {
  metricsHash: string;
  /** The newest execution with a run in it. */
  latestExecutionId: string;
  /** How many runs are in it. */
  runs: number;
};

/** What the store knows of comparing a task's runs: its groups, the one shown, and its metrics. */
export type TaskComparison = {
  task: string;
  /** The task's description, as last scored. Absent if it has none, or was never scored. */
  description?: string;
  /** Newest first: by latest execution, then by most runs. */
  groups: MetricsGroup[];
  /** The group shown: the one asked for, if the task has it, or else the first. Absent if none. */
  shown?: string;
  /** The shown group's metrics, by measurement then metric name. Empty if none. */
  metrics: MetricDefinition[];
  /** The highest collectors version seen of each harness that declares one, by harness folder. */
  collectorsVersions: Record<string, number>;
};

export interface RunDataStore {
  /** Records `record`, replacing any recorded for the same execution. */
  recordExecution(record: ExecutionRecord): Promise<void>;
  /** Records `record`, replacing any recorded for the same container run. */
  recordContainerRun(record: ContainerRunRecord): Promise<void>;
  /** Saves the summary of execution `executionId`, replacing any saved before. */
  recordSummary(executionId: string, saved: SavedSummary): Promise<void>;
  /** Every execution recorded, newest first. */
  listExecutions(): Promise<ExecutionRecord[]>;
  /** Execution `executionId`, or undefined if none is recorded. */
  getExecution(executionId: string): Promise<ExecutionRecord | undefined>;
  /** A page of executions, newest first, each with its container runs' totals, and how many match. */
  executionsPage(query: ExecutionsPageQuery): Promise<ExecutionsPage>;
  /** The container runs recorded for `executionId`, by permutation then iteration. Empty if none. */
  containerRunsOf(executionId: string): Promise<ContainerRunRecord[]>;
  /**
   * Marks the postrun images of `executionId`'s container runs as purged, or only of those `runs`
   * names if given, and returns the records as marked, by permutation then iteration. Marking a
   * run again merges the two purges (see mergePurge), so it's harmless. Runs not recorded are ignored.
   */
  markPostrunsPurged(executionId: string, purge: PostrunPurge, runs?: readonly RunKey[]): Promise<ContainerRunRecord[]>;
  /**
   * Records `scoring`'s definitions and metric values, and sets each run's metrics hash to its
   * scores', if they're of its current pass: a run remeasured since is left as it is. Values
   * already recorded under a metric hash are replaced. Runs not recorded are ignored.
   */
  recordScores(scoring: Scoring): Promise<void>;
  /**
   * The current scores of `executionId`'s container runs: of each run's current pass, under its
   * metrics hash, as last scored. A run with none, never scored or remeasured since, is left out.
   */
  scoresOf(executionId: string): Promise<RunScores[]>;
  /**
   * How `task`'s runs compare: its runs grouped by their current metrics hash, the group shown,
   * `metricsHash`'s if it has one, else the newest, that group's metric definitions, the task's
   * description, and each harness's highest collectors version. Empty groups for a task never scored.
   */
  comparisonOf(task: string, metricsHash?: string): Promise<TaskComparison>;
  /**
   * Checks the store can be used, so a run finds out before it builds or runs anything, not as
   * its first container run is recorded. Throws a RunDataStoreError if a database can't be
   * reached, or an existing file isn't a store. A missing file is fine: the first write creates it.
   */
  check(): Promise<void>;
}

/** The file of the store in `dataDir`, a `--data-dir`. */
export const storeFileIn = (dataDir: string) => `${dataDir}/runs.sqlite`;

/** A store, or a record in it, that can't be read or written: at `path`, a file, or a description of a database. */
export class RunDataStoreError extends Error {
  readonly path: string;

  constructor(path: string, message: string) {
    super(message);
    this.path = path;
  }
}


/**
 * Creates `schema`, if it's missing, and brings its tables up to date: what `db migrate` does, with
 * a URL that may. Safe to run again.
 */
export async function setupPostgres(url: string, schema: string): Promise<void> {
  await migratePostgres(url, schema);
}

export type PostgresStoreOptions = {
  /** Adds up the container runs of an execution with no saved summary. */
  totalsOf: TotalsOf;
  /** The schema holding the store's tables. */
  schema?: string;
  /** The variable holding the URL `db migrate` updates the tables with, named when they're out of date. */
  adminUrlEnv?: string;
  /** How long to wait before each retry of a query that failed. */
  retryDelaysMs?: readonly number[];
};

/**
 * Runs a query on `sql` once its database has had every migration this thunderjar knows, or throws
 * a RunDataStoreError naming `label` and what to do. A query that fails is tried again, after each
 * of `retryDelaysMs`, since a pooled connection to a shared database drops now and then, and every
 * query a store runs can be repeated: the writes are upserts, or replace in a transaction. One
 * lost write would otherwise fail a whole execution, after its container runs had finished. The
 * waits are `clock`'s.
 */
export function postgresRunner(
  clock: Pick<Clock, "sleep">,
  sql: SQL,
  label: string,
  { schema, adminUrlEnv = "THUNDERJAR_DB_URL_ADMIN", retryDelaysMs = [500, 2000] }: Omit<PostgresStoreOptions, "totalsOf">,
): <T>(query: () => Promise<T>) => Promise<T> {
  const migrationsTable = schema === undefined ? MIGRATIONS_TABLE : `${schema}.${MIGRATIONS_TABLE}`;
  // Only `db migrate` creates or changes them, with a URL that may.
  const outOfDate = (version: number) =>
    new RunDataStoreError(
      label,
      version === 0
        ? `Thunderjar's tables in the ${schema ?? "search_path"} schema aren't set up, or were set up before migrations.\nRun \`thunderjar db migrate\` with ${adminUrlEnv} set, to set them up.`
        : `Thunderjar's tables in the ${schema ?? "search_path"} schema are at version ${version}; this thunderjar needs version ${LATEST_VERSION}.\nRun \`thunderjar db migrate\` with ${adminUrlEnv} set, to update them.`,
    );
  let ready: Promise<void> | undefined;

  return async <T>(query: () => Promise<T>): Promise<T> => {
    for (let attempt = 0; ; attempt++) {
      try {
        ready ??= (async () => {
          // Databases set up before migrations existed have the tables, but not the record of them.
          const [{ recorded }] = await sql`SELECT to_regclass(${migrationsTable}) IS NOT NULL AS recorded`;
          const version = recorded ? ((await sql`SELECT coalesce(max(id), 0)::int AS version FROM ${sql(migrationsTable)}`)[0].version as number) : 0;
          if (version < LATEST_VERSION) throw outOfDate(version);
          // Migrated by a newer thunderjar: they only add, so this one can still read and write.
          if (version > LATEST_VERSION) log.warn({ store: label, version, latest: LATEST_VERSION }, "run data store is newer than this thunderjar");
        })();
        await ready;
        return await query();
      } catch (error) {
        ready = undefined;
        if (error instanceof RunDataStoreError) throw error;
        const message = error instanceof Error ? error.message : String(error);
        const delay = retryDelaysMs[attempt];
        if (delay === undefined) throw new RunDataStoreError(label, message);
        log.warn({ store: label, attempt: attempt + 1, retryInMs: delay, error: message }, "run data store query failed, retrying");
        await clock.sleep(delay);
      }
    }
  };
}

/**
 * A store that's opened by `open` on its first call, not when it's built: so building it at
 * startup never reads a config or a URL, and a command that never uses it never fails on it.
 * `open` runs once; if it throws, each call throws that error.
 */
export function lazyRunDataStore(open: () => Promise<RunDataStore>): RunDataStore {
  let opened: Promise<RunDataStore> | undefined;
  const store = () => (opened ??= open());
  return {
    recordExecution: async (record) => (await store()).recordExecution(record),
    recordContainerRun: async (record) => (await store()).recordContainerRun(record),
    recordSummary: async (executionId, saved) => (await store()).recordSummary(executionId, saved),
    listExecutions: async () => (await store()).listExecutions(),
    getExecution: async (executionId) => (await store()).getExecution(executionId),
    executionsPage: async (query) => (await store()).executionsPage(query),
    containerRunsOf: async (executionId) => (await store()).containerRunsOf(executionId),
    markPostrunsPurged: async (executionId, purge, runs) => (await store()).markPostrunsPurged(executionId, purge, runs),
    recordScores: async (scoring) => (await store()).recordScores(scoring),
    scoresOf: async (executionId) => (await store()).scoresOf(executionId),
    comparisonOf: async (task, metricsHash) => (await store()).comparisonOf(task, metricsHash),
    check: async () => (await store()).check(),
  };
}
