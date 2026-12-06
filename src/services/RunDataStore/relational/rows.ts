// Records split into the relational store's rows (tables.ts), and put back together. A record
// comes back exactly as it was recorded, including which optional fields it lacked: what columns
// can't say goes in a container run's `detail`.
import type { Axis, ContainerRunRecord, ExecutionRecord, Execution, FoundSecret, PostrunPurge, RecordedMeasure, Reply, Resolved, TokenCosts } from "../RunDataStore.ts";

/**
 * The key a container run's rows are stored under, `container_run_id`: its execution's ID, the
 * first 8 characters of its permutation's hash, and its iteration counting from 0, two digits at
 * least, e.g. `01K4X9J2E8MQZ3V7R5T0WABCDE-h4f9a21c8-i00`. A RunScores names its run by it.
 */
export const containerRunKey = ({ executionId, permutationHash, iteration }: Pick<ContainerRunRecord, "executionId" | "permutationHash" | "iteration">) =>
  `${executionId}-h${permutationHash.slice(0, 8)}-i${String(iteration - 1).padStart(2, "0")}`;

/** The pass `run`'s `result` is, `measured_pass`: 1 more than its earlier results, or 0 if it was never measured. */
export const measuredPassOf = (run: Pick<ContainerRunRecord, "result" | "earlierResults">) =>
  Object.keys(run.result).length === 0 && run.earlierResults === undefined ? 0 : 1 + (run.earlierResults?.length ?? 0);

/** A JSON column's value: anything JSON can hold, null included, or undefined for SQL's NULL. */
type Json = unknown;

export type ExecutionRow = {
  execution_id: string;
  test_case: string;
  task: string;
  status: string;
  started_at: string;
  finished_at: string | null;
  shape: Json;
  permutations: number;
  iterations: number;
  overrides: Json;
};

export type Ended = "exited" | "timedOut" | "failedToStart" | "abandonedBeforeStart" | "abandonedRunning";

/** What a container run's record needs that no column holds. */
export type Detail = {
  env?: Record<string, string>;
  secretEnv?: string[];
  harnessEnv?: string[];
  secretsFound?: FoundSecret[];
  secretSearchFailed?: string;
  failedToStart?: string;
  /** `execution.timedOut`, when `ended` doesn't say it: false, or true beside another way of ending. */
  timedOut?: boolean;
  /** How many of its turns have times: `execution.turns`'s length, if it has them. */
  turnTimes?: number;
  /** That it has `turns`: an initial prompt of several. */
  severalTurns?: true;
  /** The turns recorded without stderr, which runs were before stderr was. */
  noStderr?: number[];
  /**
   * How many turns it has, and the models its token costs name. Rows are never deleted, so a run
   * recorded again with fewer keeps the rest; these say which rows are its own.
   */
  turnCount?: number;
  models?: string[];
};

export type ContainerRunRow = {
  container_run_id: string;
  execution_id: string;
  permutation: number;
  iteration: number;
  test_case: string;
  task: string;
  ran_at: string;
  started_at: number;
  finished_at: number;
  exit_code: number | null;
  ended: Ended;
  timeout_seconds: number | null;
  session_id: string | null;
  token_costs_outcome: string | null;
  api_duration_ms: number | null;
  measured_pass: number | null;
  metrics_hash: string | null;
  postrun_image: string;
  purged_at: string | null;
  purged_from: string | null;
  purge_reason: string | null;
  detail: Detail;
};

export type PermutationRow = {
  execution_id: string;
  permutation: number;
  permutation_hash: string;
  harness: string;
  harness_version: string;
  model_id: string;
  model: string | null;
};

export type ParameterRow = { execution_id: string; permutation: number; axis: string; name: string; parameter_hash: string; resolved: Json };

export type TurnRow = {
  container_run_id: string;
  turn: number;
  started_at: number | null;
  finished_at: number | null;
  exit_code: number | null;
  harness_result: string | null;
  harness_stderr: string | null;
  reply: Json;
};

export type TokenCostRow = {
  container_run_id: string;
  model: string;
  ordinal: number;
  input_tokens: number;
  output_tokens: number;
  cache_creation_tokens: number;
  cache_read_tokens: number;
  cost_usd: number | null;
  cost_basis: string | null;
};

export type MeasureRow = {
  container_run_id: string;
  pass: number;
  measurement: string;
  measurement_hash: string;
  collectors_version: number | null;
  instrument: string;
  measured_at: string;
  outcome: string;
  data: Json;
  message: string | null;
};

/** A container run's rows, in every table but executions. */
export type ContainerRunRows = {
  run: ContainerRunRow;
  permutation: PermutationRow;
  parameters: ParameterRow[];
  turns: TurnRow[];
  tokenCosts: TokenCostRow[];
  measures: MeasureRow[];
};

/** `value`, or null if it's undefined: a column's value for an absent field. */
const orNull = <T>(value: T | undefined): T | null => (value === undefined ? null : value);

/** `{ [key]: value }`, or nothing if value is null or undefined, to spread into a record. */
const present = <K extends string, V>(key: K, value: V | null | undefined) => (value === null || value === undefined ? {} : ({ [key]: value } as { [P in K]: V }));

export function executionRow(record: ExecutionRecord): ExecutionRow {
  return {
    execution_id: record.executionId,
    test_case: record.testCase,
    task: record.task,
    status: record.status,
    started_at: record.startedAt,
    finished_at: orNull(record.finishedAt),
    shape: record.matrix.shape,
    permutations: record.matrix.permutations,
    iterations: record.matrix.iterations,
    overrides: record.overrides,
  };
}

export function executionFromRow(row: ExecutionRow): ExecutionRecord {
  return {
    executionId: row.execution_id,
    testCase: row.test_case,
    task: row.task,
    startedAt: row.started_at,
    ...present("finishedAt", row.finished_at),
    status: row.status as ExecutionRecord["status"],
    matrix: { shape: row.shape as number[], permutations: row.permutations, iterations: row.iterations },
    ...(row.overrides === undefined ? {} : { overrides: row.overrides as ExecutionRecord["overrides"] }),
  };
}

const endedOf = (execution: Execution): Ended => {
  if (execution.abandoned === "beforeStart") return "abandonedBeforeStart";
  if (execution.abandoned === "running") return "abandonedRunning";
  if (execution.failedToStart !== undefined) return "failedToStart";
  if (execution.timedOut === true) return "timedOut";
  return "exited";
};

/** The outcome as columns, and back. */
function measureColumns(measure: RecordedMeasure): Pick<MeasureRow, "outcome" | "data" | "message"> {
  const { outcome } = measure;
  if (outcome.outcome === "measured") return { outcome: "measured", data: outcome.data, message: null };
  if (outcome.outcome === "skipped") return { outcome: "skipped", data: undefined, message: orNull(outcome.reason) };
  return { outcome: "erroredWhileMeasuring", data: undefined, message: outcome.error.message };
}

function measureFromRow(row: MeasureRow): RecordedMeasure {
  const outcome: RecordedMeasure["outcome"] =
    row.outcome === "measured"
      ? { outcome: "measured", data: row.data }
      : row.outcome === "skipped"
        ? { outcome: "skipped", ...present("reason", row.message) }
        : { outcome: "erroredWhileMeasuring", error: { message: row.message ?? "" } };
  return { instrument: row.instrument, contentHash: row.measurement_hash, measuredAt: row.measured_at, outcome, ...present("collectorsVersion", row.collectors_version) };
}

export function containerRunRows(record: ContainerRunRecord): ContainerRunRows {
  const id = containerRunKey(record);
  const { execution } = record;
  const ended = endedOf(execution);

  // Each earlier result is a pass, oldest first; `result` the latest.
  const passes = [...(record.earlierResults ?? []), record.result];
  const unmeasured = passes.length === 1 && Object.keys(record.result).length === 0;
  const measures = passes.flatMap((result, index) =>
    Object.entries(result).map(([measurement, measure]): MeasureRow => ({
      container_run_id: id,
      pass: index + 1,
      measurement,
      measurement_hash: measure.contentHash,
      collectors_version: measure.collectorsVersion ?? null,
      instrument: measure.instrument,
      measured_at: measure.measuredAt,
      ...measureColumns(measure),
    })),
  );

  // A single prompt is one turn, holding the run's own result file, stderr and reply.
  const turnRecords = record.turns ?? [{ harnessResult: record.harnessResult, harnessStderr: record.harnessStderr, reply: record.reply }];
  const turnCount = Math.max(turnRecords.length, execution.turns?.length ?? 0);
  const turns = Array.from({ length: turnCount }, (_, index): TurnRow => {
    const times = execution.turns?.[index];
    const left = turnRecords[index];
    return {
      container_run_id: id,
      turn: index + 1,
      started_at: orNull(times?.startedAt),
      finished_at: orNull(times?.finishedAt),
      exit_code: orNull(times?.exitCode),
      harness_result: orNull(left?.harnessResult),
      harness_stderr: orNull(left?.harnessStderr),
      reply: left?.reply,
    };
  });
  const noStderr = turnRecords.flatMap((turn, index) => (turn.harnessStderr === undefined ? [index + 1] : []));

  const tokenCosts = record.tokenCosts;
  const detail: Detail = {
    ...present("env", record.env),
    ...present("secretEnv", record.secretEnv),
    ...present("harnessEnv", record.harnessEnv),
    ...present("secretsFound", record.secretsFound),
    ...present("secretSearchFailed", record.secretSearchFailed),
    ...present("failedToStart", execution.failedToStart),
    ...(execution.timedOut !== undefined && (ended !== "timedOut") ? { timedOut: execution.timedOut } : {}),
    ...present("turnTimes", execution.turns?.length),
    ...(record.turns === undefined ? {} : { severalTurns: true as const }),
    ...(noStderr.length === 0 ? {} : { noStderr }),
    turnCount,
    ...(tokenCosts?.outcome === "collected" ? { models: tokenCosts.models.map((m) => m.model) } : {}),
  };

  return {
    run: {
      container_run_id: id,
      execution_id: record.executionId,
      permutation: record.permutation,
      iteration: record.iteration,
      test_case: record.testCase,
      task: record.task,
      ran_at: record.ranAt,
      started_at: execution.startedAt,
      finished_at: execution.finishedAt,
      exit_code: execution.exitCode,
      ended,
      timeout_seconds: orNull(execution.timeoutSeconds),
      session_id: orNull(record.sessionId),
      token_costs_outcome: tokenCosts === undefined ? null : tokenCosts.outcome === "collected" ? "collected" : tokenCosts.reason,
      api_duration_ms: tokenCosts?.outcome === "collected" ? orNull(tokenCosts.apiDurationMs) : null,
      measured_pass: unmeasured ? null : passes.length,
      metrics_hash: null,
      postrun_image: record.postrunImage,
      purged_at: orNull(record.postrunPurge?.purgedAt),
      purged_from: orNull(record.postrunPurge?.from),
      purge_reason: orNull(record.postrunPurge?.reason),
      detail,
    },
    permutation: {
      execution_id: record.executionId,
      permutation: record.permutation,
      permutation_hash: record.permutationHash,
      harness: record.harnessModel.harness,
      harness_version: record.harnessModel.version,
      model_id: record.harnessModel.modelId,
      model: orNull(record.harnessModel.model),
    },
    parameters: Object.entries(record.parameters).map(([axis, parameter]) => ({
      execution_id: record.executionId,
      permutation: record.permutation,
      axis,
      name: parameter.name,
      parameter_hash: parameter.parameterHash,
      // Null is a value it can resolve to; undefined, a parameter with no `resolve`, is SQL's NULL.
      resolved: parameter.resolved,
    })),
    turns,
    tokenCosts:
      tokenCosts?.outcome === "collected"
        ? tokenCosts.models.map((model, ordinal) => ({
            container_run_id: id,
            model: model.model,
            ordinal,
            input_tokens: model.inputTokens,
            output_tokens: model.outputTokens,
            cache_creation_tokens: model.cacheCreationTokens,
            cache_read_tokens: model.cacheReadTokens,
            cost_usd: orNull(model.costUsd),
            cost_basis: orNull(model.costBasis),
          }))
        : [],
    measures,
  };
}

/** A container run's record, from its rows; each list in any order. */
export function containerRunFromRows(rows: ContainerRunRows): ContainerRunRecord {
  const { run, permutation, detail } = { ...rows, detail: rows.run.detail };
  const turns = [...rows.turns].sort((a, b) => a.turn - b.turn).slice(0, detail.turnCount);
  const noStderr = new Set(detail.noStderr ?? []);
  const turnRecord = (turn: TurnRow) => ({
    harnessResult: turn.harness_result,
    ...(noStderr.has(turn.turn) ? {} : { harnessStderr: turn.harness_stderr }),
    reply: turn.reply as Reply,
  });
  const last = turns.at(-1);
  const top = last === undefined ? { harnessResult: null } : turnRecord(last);

  const execution: Execution = {
    startedAt: run.started_at,
    finishedAt: run.finished_at,
    exitCode: run.exit_code,
    ...(run.ended === "timedOut" ? { timedOut: true } : present("timedOut", detail.timedOut)),
    ...present("timeoutSeconds", run.timeout_seconds),
    ...present("failedToStart", detail.failedToStart),
    ...(run.ended === "abandonedBeforeStart" ? { abandoned: "beforeStart" as const } : run.ended === "abandonedRunning" ? { abandoned: "running" as const } : {}),
    ...(detail.turnTimes === undefined
      ? {}
      : { turns: turns.slice(0, detail.turnTimes).map((turn) => ({ startedAt: turn.started_at!, finishedAt: turn.finished_at!, exitCode: turn.exit_code! })) }),
  };

  const models = [...rows.tokenCosts].filter((m) => detail.models === undefined || detail.models.includes(m.model))
    .sort((a, b) => a.ordinal - b.ordinal);
  const tokenCosts: TokenCosts | undefined =
    run.token_costs_outcome === null
      ? undefined
      : run.token_costs_outcome === "collected"
        ? {
            outcome: "collected",
            models: models.map((m) => ({
              model: m.model,
              inputTokens: m.input_tokens,
              outputTokens: m.output_tokens,
              cacheCreationTokens: m.cache_creation_tokens,
              cacheReadTokens: m.cache_read_tokens,
              ...present("costUsd", m.cost_usd),
              ...present("costBasis", m.cost_basis as "list" | "managed" | "unknown" | null),
            })),
            ...present("apiDurationMs", run.api_duration_ms),
          }
        : { outcome: "unavailable", reason: run.token_costs_outcome as "absent" | "unparseable" | "notReported" };

  const passes = run.measured_pass ?? 0;
  const resultOf = (pass: number) =>
    Object.fromEntries(rows.measures.filter((m) => m.pass === pass).map((m) => [m.measurement, measureFromRow(m)])) as Record<string, RecordedMeasure>;

  const purge: PostrunPurge | undefined =
    run.purged_at === null ? undefined : { purgedAt: run.purged_at, from: run.purged_from as PostrunPurge["from"], ...present("reason", run.purge_reason) };

  const parameters = Object.fromEntries(
    rows.parameters.map((p) => [
      p.axis,
      { name: p.name, parameterHash: p.parameter_hash, ...(p.resolved === undefined ? {} : { resolved: p.resolved as Resolved }) },
    ]),
  ) as ContainerRunRecord["parameters"];

  return {
    executionId: run.execution_id,
    testCase: run.test_case,
    task: run.task,
    permutation: run.permutation,
    permutationHash: permutation.permutation_hash,
    iteration: run.iteration,
    postrunImage: run.postrun_image,
    ranAt: run.ran_at,
    parameters,
    harnessModel: {
      harness: permutation.harness,
      version: permutation.harness_version,
      modelId: permutation.model_id,
      ...present("model", permutation.model),
    },
    ...present("env", detail.env),
    ...present("secretEnv", detail.secretEnv),
    ...present("harnessEnv", detail.harnessEnv),
    execution,
    harnessResult: top.harnessResult,
    ...("harnessStderr" in top ? { harnessStderr: top.harnessStderr } : {}),
    ...("reply" in top ? present("reply", top.reply) : {}),
    ...present("tokenCosts", tokenCosts),
    ...present("sessionId", run.session_id),
    ...(detail.severalTurns ? { turns: turns.map(turnRecord) } : {}),
    result: passes === 0 ? {} : resultOf(passes),
    ...(passes > 1 ? { earlierResults: Array.from({ length: passes - 1 }, (_, index) => resultOf(index + 1)) } : {}),
    ...present("postrunPurge", purge),
    ...present("secretsFound", detail.secretsFound),
    ...present("secretSearchFailed", detail.secretSearchFailed),
  };
}

/** The rows of some container runs, as their tables give them. */
export type RunTables = {
  runs: ContainerRunRow[];
  permutations: PermutationRow[];
  parameters: ParameterRow[];
  turns: TurnRow[];
  tokenCosts: TokenCostRow[];
  measures: MeasureRow[];
};

/** The container runs of one execution, from their rows; `runs` in the order they're given back. */
export function containerRunsFromTables(tables: RunTables): ContainerRunRecord[] {
  return tables.runs.map((run) => {
    const ofRun = <R extends { container_run_id: string }>(rows: R[]) => rows.filter((row) => row.container_run_id === run.container_run_id);
    return containerRunFromRows({
      run,
      permutation: tables.permutations.find((p) => p.permutation === run.permutation)!,
      parameters: tables.parameters.filter((p) => p.permutation === run.permutation),
      turns: ofRun(tables.turns),
      tokenCosts: ofRun(tables.tokenCosts),
      measures: ofRun(tables.measures),
    });
  });
}

export type { Axis };
