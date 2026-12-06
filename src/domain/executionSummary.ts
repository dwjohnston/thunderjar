// An execution's recorded results, summarised: a summary per permutation, combining its iterations,
// and which parameters vary between permutations. Metrics are the store's: the metric values its
// runs were scored with, and the definitions of the group shown (see TaskComparison). A run whose
// current scores aren't of that group is outdated: left out of the metrics, its costs and timings
// still counted. `show` prints it, as a table or as JSON, and `view` renders it, so the two always
// agree. It holds only plain data, so it serialises as JSON, and needs no project code.
import { AXES, type Axis } from "./config/permutations.ts";
import type { Better, Stat, TokenCosts } from "../export/declarations.ts";
import type { ContainerRunRecord, ExecutionRecord, FoundSecret, MetricsGroup, PostrunPurge, RunScores, TaskComparison } from "../services/RunDataStore/RunDataStore.ts";
import type { ScoreKind } from "../instruments/instrument.ts";
import { STATS } from "../instruments/stats.ts";
import { type AggregatedMeasurement, aggregateScored, type LeftOut } from "./aggregate.ts";
import { containerRunId } from "./containerRunId.ts";
import { agentEnd, endedCleanly, failureHint, knownCost, totalTokens } from "./runFacts.ts";

/** Values across a permutation's iterations: their mean, least and greatest, and how many iterations had one. */
export type Spread = { mean: number; min: number; max: number; of: number };

/** One permutation's iterations, combined. */
export type PermutationSummary = {
  /** Its place in the matrix, counting from 1. */
  permutation: number;
  /** Each parameter's name, or undefined if no container run of it was recorded. */
  parameters?: Record<Axis, string>;
  /** Its harness, version and model, as its first container run recorded them. */
  harnessModel?: ContainerRunRecord["harnessModel"];
  /** How many of its iterations have a container run recorded. */
  iterations: number;
  /** How long its agents ran, in ms. */
  durationMs?: Spread;
  /** Its runs' tokens, over the runs that reported them. */
  tokens?: Spread;
  /** Its runs' cost in dollars, over the runs whose cost can be trusted. */
  costUsd?: Spread;
  /** How its agents ended, e.g. `done` or `exited 1`, and how many runs ended each way, most first. */
  agent: { end: string; runs: number }[];
  /**
   * Its runs whose agent exited non-zero, timed out, or left no result file, with a hint of why:
   * the last line of its stderr, or else of its result file, if it has one.
   */
  unclean: { run: string; end: string; why?: string }[];
  /** Each measurement's measures, read by its metrics and combined, keyed by name. */
  measures: Record<string, AggregatedMeasurement>;
  /** Its iterations left out of a measurement's metrics, or of one metric, and why, by run name. */
  leftOut: (Omit<LeftOut, "iteration"> & { run: string })[];
  /** Its runs without token costs collected, and why: undefined if recorded before token costs were. */
  withoutTokenCosts: { run: string; tokenCosts?: TokenCosts }[];
  /** Its runs whose postrun image was purged, and when. Their measures still count while they compare: they just can't be retaken. */
  purged: ({ run: string } & PostrunPurge)[];
  /**
   * Its measured runs whose current scores aren't of the group shown, or that were never scored:
   * left out of every metric. A purged one can't be remeasured, so stays outdated.
   */
  outdated: { run: string; purged: boolean }[];
  /** Its measured runs whose measures read older collectors than their harness's highest, or no known version. */
  olderCollectors: { run: string; collectorsVersion?: number; highest: number }[];
  /** The secrets found in its runs' postrun images' files, by run, by name, never value. Absent if none was. */
  secretsFound?: ({ run: string } & FoundSecret)[];
};

/** A metric as declared: its name, its statistic, the kind of score that combines, and which way is better. */
export type SummarisedMetric = { name: string; stat: Stat; kind: ScoreKind; better?: Better };

export type ExecutionSummary = {
  execution: ExecutionRecord;
  /** The task's description, as the store has it. */
  description?: string;
  /** The complete metrics hash of the group shown. Absent if the task's runs were never scored. */
  metricsHash?: string;
  /** The task's groups of runs that compare, newest first. */
  groups: MetricsGroup[];
  /** The shown group's measurements, by name, and each one's metrics, by name. */
  measurements: { name: string; metrics: SummarisedMetric[] }[];
  /** The axes whose parameter differs between container runs. */
  varyingAxes: Axis[];
  /** The parameters every container run shares. */
  commonParameters: { axis: Axis; name: string }[];
  /** Whether any container run was recorded with token costs: runs recorded before they were have none. */
  recordsTokenCosts: boolean;
  /** One per permutation in the matrix, in order, including any without container runs. */
  permutations: PermutationSummary[];
};

/** A container run's name in its execution: `<permutation>-<iteration>`. */
export const runName = ({ permutation, iteration }: Pick<ContainerRunRecord, "permutation" | "iteration">) => `${permutation}-${iteration}`;

/** The spread of `values`, of `values.length` iterations, or undefined if there are none. */
function spread(values: number[]): Spread | undefined {
  if (values.length === 0) return undefined;
  return { mean: values.reduce((a, b) => a + b, 0) / values.length, min: Math.min(...values), max: Math.max(...values), of: values.length };
}

/** How many of each value, most first, ties in the order first seen. */
function tally(values: string[]): { end: string; runs: number }[] {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].map(([end, runs]) => ({ end, runs })).sort((a, b) => b.runs - a.runs);
}

/** The store's scores of an execution's runs, and how its task's runs compare. */
export type StoredScores = { comparison: TaskComparison; scores: RunScores[] };

/** How a run stands against the group shown. */
export type RunStanding = {
  /** Its current scores are of the group shown. */
  comparable: boolean;
  /** It was measured, but isn't comparable: its metrics are blank. */
  outdated: boolean;
  purged: boolean;
  /** Its harness's highest collectors version, and its measures', if older or unknown. Absent if it isn't measured, or isn't behind. */
  olderCollectors?: { collectorsVersion?: number; highest: number };
};

/** The collectors version its current measures read: the lowest, or undefined if any has none. */
function collectorsVersionOf(run: ContainerRunRecord): number | undefined {
  const versions = Object.values(run.result).map((m) => m.collectorsVersion);
  return versions.some((v) => v === undefined) ? undefined : Math.min(...(versions as number[]));
}

/** How `run`, with its current `scores` if it has any, stands against `comparison`'s shown group. */
export function runStanding(run: ContainerRunRecord, scores: RunScores | undefined, comparison: Pick<TaskComparison, "shown" | "collectorsVersions">): RunStanding {
  const measured = Object.keys(run.result).length > 0;
  const comparable = measured && comparison.shown !== undefined && scores?.metricsHash === comparison.shown;
  const highest = comparison.collectorsVersions[run.harnessModel.harness];
  const version = collectorsVersionOf(run);
  const behind = measured && highest !== undefined && (version === undefined || version < highest);
  return {
    comparable,
    outdated: measured && !comparable,
    purged: run.postrunPurge !== undefined,
    ...(behind ? { olderCollectors: { ...(version === undefined ? {} : { collectorsVersion: version }), highest } } : {}),
  };
}

function summarisePermutation(permutation: number, runs: ContainerRunRecord[], measurements: ExecutionSummary["measurements"], stored: StoredScores): PermutationSummary {
  const [first] = runs;
  const secretsFound = runs.flatMap((run) => (run.secretsFound ?? []).map((secret) => ({ run: runName(run), ...secret })));
  const scoresOf = (run: ContainerRunRecord) => stored.scores.find((s) => s.containerRunId === containerRunId(run));
  const standings = runs.map((run) => ({ run, standing: runStanding(run, scoresOf(run), stored.comparison) }));
  const comparable = standings.filter(({ standing }) => standing.comparable).map(({ run }) => run);
  const { measures, leftOut } = runs.length === 0 ? { measures: {}, leftOut: [] } : aggregateScored(comparable, (run) => scoresOf(run)?.values ?? [], measurements);
  return {
    permutation,
    parameters: first && (Object.fromEntries(AXES.map((axis) => [axis, first.parameters[axis].name])) as Record<Axis, string>),
    harnessModel: first?.harnessModel,
    iterations: runs.length,
    durationMs: spread(runs.map(({ execution }) => execution.finishedAt - execution.startedAt)),
    tokens: spread(runs.flatMap(({ tokenCosts }) => totalTokens(tokenCosts) ?? [])),
    costUsd: spread(runs.flatMap(({ tokenCosts }) => knownCost(tokenCosts) ?? [])),
    agent: tally(runs.map(({ execution, harnessResult }) => agentEnd(execution, harnessResult))),
    unclean: runs
      .filter(({ execution, harnessResult }) => !endedCleanly(execution, harnessResult))
      .map((run) => {
        const why = failureHint(run);
        return { run: runName(run), end: agentEnd(run.execution, run.harnessResult), ...(why !== undefined && { why }) };
      }),
    measures,
    leftOut: leftOut.map(({ iteration, ...rest }) => ({ run: runName({ permutation, iteration }), ...rest })),
    withoutTokenCosts: runs.filter(({ tokenCosts }) => tokenCosts?.outcome !== "collected").map((run) => ({ run: runName(run), tokenCosts: run.tokenCosts })),
    purged: runs.flatMap((run) => (run.postrunPurge === undefined ? [] : [{ run: runName(run), ...run.postrunPurge }])),
    outdated: standings.filter(({ standing }) => standing.outdated).map(({ run, standing }) => ({ run: runName(run), purged: standing.purged })),
    olderCollectors: standings.flatMap(({ run, standing }) => (standing.olderCollectors === undefined ? [] : [{ run: runName(run), ...standing.olderCollectors }])),
    ...(secretsFound.length > 0 && { secretsFound }),
  };
}

/** `comparison`'s metrics, by measurement. */
function measurementsOf({ metrics }: TaskComparison): ExecutionSummary["measurements"] {
  return [...Map.groupBy(metrics, (m) => m.measurement)].map(([name, ofMeasurement]) => ({
    name,
    metrics: ofMeasurement.map(({ metric, stat, better }) => ({ name: metric, stat: stat as Stat, kind: STATS[stat as Stat], ...(better === undefined ? {} : { better }) })),
  }));
}

/**
 * `execution`'s container runs summarised, a summary per permutation of its matrix, with each
 * metric combined from `stored`, the store's scores, of the runs in the group it shows.
 */
export function summariseExecution(execution: ExecutionRecord, runs: ContainerRunRecord[], stored: StoredScores): ExecutionSummary {
  const measurements = measurementsOf(stored.comparison);
  const permutations = Array.from({ length: execution.matrix.permutations }, (_, i) =>
    summarisePermutation(
      i + 1,
      runs.filter((run) => run.permutation === i + 1),
      measurements,
      stored,
    ),
  );
  const namesOf = (axis: Axis) => new Set(runs.map(({ parameters }) => parameters[axis].name));
  const { description, shown, groups } = stored.comparison;
  return {
    execution,
    ...(description === undefined ? {} : { description }),
    ...(shown === undefined ? {} : { metricsHash: shown }),
    groups,
    measurements,
    varyingAxes: AXES.filter((axis) => namesOf(axis).size > 1),
    commonParameters: runs.length === 0 ? [] : AXES.filter((axis) => namesOf(axis).size === 1).map((axis) => ({ axis, name: runs[0]!.parameters[axis].name })),
    recordsTokenCosts: runs.some(({ tokenCosts }) => tokenCosts !== undefined),
    permutations,
  };
}
