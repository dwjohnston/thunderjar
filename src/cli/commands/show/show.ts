// `thunderjar show <execution> [container run]`: the recorded results of an execution, one row per
// permutation with each metric aggregated across its iterations, or one container run's record.
// Metrics are the store's: the values runs were scored with, under the metrics hash of the group
// shown, the newest by default. A run outside that group is outdated: its metrics are blank.
import type { Services } from "../../services.ts";
import { Command } from "commander";
import { findThunderjarRoot } from "../../../domain/config/projectFiles.ts";
import { hasOverrides, showOverrides } from "../../../domain/config/overrides.ts";
import { AXES, abbreviateHash } from "../../../domain/config/permutations.ts";
import type { ModelTokenCosts, Reply, Stat, TokenCosts } from "../../../domain/declarations.ts";
import { STATS } from "../../../instruments/instruments.ts";
import { containerRunId } from "../../../domain/containerRunId.ts";
import { type ExecutionSummary, type PermutationSummary, type RunStanding, runName, runStanding, type StoredScores, summariseExecution } from "../../../domain/executionSummary.ts";
import {
  type ContainerRunRecord,
  type ExecutionRecord,
  type MetricDefinition,
  type PostrunPurge,
  type PurgedFrom,
  type RecordedOutcome,
  type RunDataStore,
  RunDataStoreError,
  type RunScores,
} from "../../../services/RunDataStore/RunDataStore.ts";
import { type Paint, padEnd, plain, visibleLength } from "../../../utils/colour.ts";
import { reportingConfigErrors } from "../../configErrors.ts";
import { dataDirOption } from "../../dataDir.ts";
import { displayPath } from "../../../utils/paths.ts";
import { agentEnd, endedCleanly } from "../../../domain/runFacts.ts";
import { dollars, duration, minute, plural, showValue, thousands } from "../../../utils/format.ts";
import { paintStatus, secretFiles, showResolved, showStat } from "../../../domain/format.ts";

/** The services a helper writes its output and exit code with. */
type Out = Pick<Services, "displayer" | "io" | "fs" | "moduleLoader" | "runDataStore" | "runDataStoreLocation">;

const GAP = "   ";

/** `label  value` lines, the labels padded to the widest so the values line up. */
const labelled = (lines: [label: string, value: string][], paint: Paint) => {
  const width = Math.max(...lines.map(([label]) => label.length));
  return lines.map(([label, value]) => `${paint.dim(label.padEnd(width))}  ${value}`);
};

/** Rows of cells in columns two spaces apart, each padded to its widest cell, indented by two. */
function columns(rows: string[][]): string[] {
  const widths = rows[0]!.map((_, i) => Math.max(...rows.map((row) => visibleLength(row[i] ?? ""))));
  return rows.map((row) => `  ${row.map((cell, i) => padEnd(cell, widths[i]!)).join("  ")}`.trimEnd());
}

/** A recorded measure's value, or why it has none, with its reason. */
function showOutcome(outcome: RecordedOutcome | undefined, paint: Paint): string {
  if (outcome === undefined) return paint.dim("not measured");
  if (outcome.outcome === "skipped") return paint.yellow(`skipped${outcome.reason === undefined ? "" : `  (${outcome.reason})`}`);
  if (outcome.outcome === "erroredWhileMeasuring") return paint.red(`errored while measuring  (${outcome.error.message})`);
  return showValue(outcome.data, undefined, paint);
}

/** Why a run's token costs weren't collected. */
const notCollected = (costs: TokenCosts | undefined, paint: Paint) =>
  paint.dim(costs === undefined ? "not recorded" : costs.outcome === "unavailable" ? `not reported  (${costs.reason})` : "");

/**
 * A permutation's mean tokens and mean cost, over the runs that have them, starred if that leaves
 * one out: never counting a run without them as zero. A cost only from runs whose cost can be
 * trusted, and `—` if none's can.
 */
function costColumns({ iterations, tokens, costUsd }: PermutationSummary, paint: Paint): [tokens: string, cost: string] {
  const star = (n: number) => (n < iterations ? paint.yellow("*") : "");
  return [
    tokens === undefined ? paint.dim("not reported") : `${thousands(tokens.mean)}${star(tokens.of)}`,
    costUsd === undefined ? paint.dim("—") : `${dollars(costUsd.mean)}${star(costUsd.of)}`,
  ];
}

/** A run's token costs, a row per model, or why there are none. */
function tokenCostLines(costs: TokenCosts, paint: Paint): string[] {
  if (costs.outcome === "unavailable") return [paint.dim(`  none  (${costs.reason})`)];
  const cost = ({ costUsd, costBasis }: ModelTokenCosts) =>
    costUsd === undefined
      ? paint.dim("not reported")
      : costBasis === "unknown"
        ? paint.dim(`not reported  (its price table doesn't know the model)`)
        : dollars(costUsd);
  return columns([
    ["model", "input", "output", "cache write", "cache read", "cost"].map(paint.dim),
    ...costs.models.map((model) => [
      paint.magenta(model.model),
      thousands(model.inputTokens),
      thousands(model.outputTokens),
      thousands(model.cacheCreationTokens),
      thousands(model.cacheReadTokens),
      cost(model),
    ]),
  ]);
}

/** Why an iteration was left out of a measurement's metrics, or of one metric. */
function showLeftOut({ why, reason }: PermutationSummary["leftOut"][number], paint: Paint): string {
  const because = reason === undefined ? "" : `  (${reason})`;
  switch (why) {
    case "skipped":
      return paint.yellow(`skipped${because}`);
    case "erroredWhileMeasuring":
      return paint.red(`errored while measuring${because}`);
    case "notMeasured":
      return paint.dim("not measured");
    case "notApplicable":
      return paint.dim("not applicable");
    case "scoreFailed":
      return paint.red(`score failed${because}`);
  }
}

/** A metric's column header: its identity, `<measurement>.<metric>`, and `↑` or `↓` if higher or lower is better. */
export const metricHeader = (measurement: string, { name, better }: { name: string; better?: string }) =>
  `${measurement}.${name}${better === "higher" ? " ↑" : better === "lower" ? " ↓" : ""}`;

/**
 * The execution's table: a row per permutation, `<n>  <its varying parameters>`, with its
 * container runs, and a column per metric, headed by its identity. The container runs whose agent
 * exited non-zero, timed out or left no result file are listed below. A metric that leaves an
 * iteration out is starred, and why each was left out is listed below.
 */
function permutationTable(summary: ExecutionSummary, paint: Paint): string[] {
  const { execution, measurements, recordsTokenCosts, permutations } = summary;
  // With none varying, every parameter shows.
  const axes = summary.varyingAxes.length > 0 ? summary.varyingAxes : [...AXES];
  const metricColumns = measurements.flatMap(({ name, metrics }) => metrics.map((metric) => ({ measurement: name, metric })));
  const numberWidth = String(execution.matrix.permutations).length;

  const rows: string[][] = [];
  const leftOut: string[][] = [];
  for (const permutation of permutations) {
    const number = String(permutation.permutation).padStart(numberWidth);
    const { parameters, measures, iterations } = permutation;
    if (parameters === undefined) {
      rows.push([paint.bold(number), paint.dim("no container runs")]);
      continue;
    }
    for (const left of permutation.leftOut) {
      leftOut.push([paint.bold(left.run), paint.blue(left.metric === undefined ? left.measurement : `${left.measurement}.${left.metric}`), showLeftOut(left, paint)]);
    }
    if (recordsTokenCosts) {
      for (const { run, tokenCosts } of permutation.withoutTokenCosts) leftOut.push([paint.bold(run), paint.blue("tokens"), notCollected(tokenCosts, paint)]);
    }
    rows.push([
      paint.bold(number),
      paint.magenta(axes.map((axis) => parameters[axis]).join(" | ")),
      `${(iterations < execution.matrix.iterations ? paint.yellow : paint.dim)(`${iterations}/${execution.matrix.iterations}`)}${permutation.olderCollectors.length > 0 ? paint.yellow("*") : ""}`,
      ...metricColumns.map(({ measurement, metric }) => {
        const { stat, value, applicable } = measures[measurement]!.metrics[metric.name]!;
        const shown = showStat(stat, value, applicable);
        return `${value === undefined ? paint.dim(shown) : shown}${applicable < iterations ? paint.yellow("*") : ""}`;
      }),
      ...(recordsTokenCosts ? costColumns(permutation, paint) : []),
    ]);
  }

  const header = [
    "",
    axes.join(" | "),
    "runs",
    ...metricColumns.map(({ measurement, metric }) => metricHeader(measurement, metric)),
    ...(recordsTokenCosts ? ["tokens (mean)", "cost (mean)"] : []),
  ];
  const widths = header.map((cell, i) => Math.max(cell.length, ...rows.map((row) => visibleLength(row[i] ?? ""))));
  const line = (cells: string[]) => ` ${cells.map((cell, i) => padEnd(cell, widths[i]!)).join(GAP)}`.trimEnd();

  const lines = [paint.dim(line(header)), ...rows.map(line)];
  const unclean = permutations.flatMap((permutation) => permutation.unclean);
  if (unclean.length > 0) {
    lines.push("", paint.red("! Agents that didn't end cleanly:"), ...columns(unclean.map(({ run, end, why }) => [paint.bold(run), paint.red(end), ...(why === undefined ? [] : [paint.dim(why)])])));
  }
  const secrets = permutations.flatMap((permutation) => permutation.secretsFound ?? []);
  if (secrets.length > 0) {
    lines.push("", paint.red("! Postrun images that hold a secret's value in their files:"), ...columns(secrets.map((secret) => [paint.bold(secret.run), paint.red(secret.name), secretFiles(secret)])));
    lines.push("  If one was pushed, treat its secrets as exposed, and rotate them.");
  }
  if (leftOut.length > 0) lines.push("", paint.yellow("* Left out:"), ...columns(leftOut));
  const outdated = permutations.flatMap((permutation) => permutation.outdated);
  if (outdated.length > 0) {
    lines.push(
      "",
      paint.yellow("Outdated, so left out of every metric: scored under another metrics hash, or never scored:"),
      ...columns(outdated.map(({ run, purged }) => [paint.bold(run), purged ? paint.dim("purged: can't be remeasured") : paint.dim("remeasure or rescore it to compare")])),
    );
  }
  const older = permutations.flatMap((permutation) => permutation.olderCollectors);
  if (older.length > 0) lines.push("", paint.yellow("* Measured with older collectors than their harness's latest:"), ...columns(older.map((o) => [paint.bold(o.run), collectorsText(o, paint)])));
  const purged = purgedLines(permutations, paint);
  if (purged.length > 0) lines.push("", paint.dim("Postrun images purged:"), ...purged);
  return lines;
}

/** A run's collectors version against its harness's highest. */
const collectorsText = ({ collectorsVersion, highest }: { collectorsVersion?: number; highest: number }, paint: Paint) =>
  paint.dim(`collectors ${collectorsVersion === undefined ? "version unknown" : `v${collectorsVersion}`}, latest v${highest}`);

/** The group shown, and how many others the task has. */
function groupLine({ metricsHash, groups }: ExecutionSummary, paint: Paint): [string, string][] {
  if (metricsHash === undefined) return [["Metrics", paint.dim("none: the task's runs were never scored. Score them with `thunderjar rescore <task>`.")]];
  const others = groups.length - 1;
  return [["Metrics", `${paint.cyan(abbreviateHash(metricsHash))}${others === 0 ? "" : paint.dim(`  (${plural(others, "other group")} of this task's runs: pick one with --metrics-hash)`)}`]];
}

/** Where a postrun image was purged from, in words. */
const purgedFromText = (from: PurgedFrom) =>
  from === "daemon" ? "the local daemon" : from === "imageStore" ? "the image store" : "the local daemon and the image store";

/** A purge: when, to the minute, where from, and why, if it says. */
const showPurge = ({ purgedAt, from, reason }: PostrunPurge, paint: Paint) =>
  `${minute(purgedAt)}, from ${purgedFromText(from)}${reason === undefined ? "" : paint.dim(`  (${reason})`)}`;

/**
 * The runs whose postrun images were purged, a line per purge, so a whole execution purged at
 * once is one line: its runs, or `all <n> runs`, then when, where from and why.
 */
function purgedLines(permutations: PermutationSummary[], paint: Paint): string[] {
  const groups = new Map<string, { purge: PostrunPurge; runs: string[] }>();
  for (const { run, ...purge } of permutations.flatMap((permutation) => permutation.purged)) {
    const key = JSON.stringify([minute(purge.purgedAt), purge.from, purge.reason]);
    const group = groups.get(key) ?? groups.set(key, { purge, runs: [] }).get(key)!;
    group.runs.push(run);
  }
  if (groups.size === 0) return [];
  const total = permutations.reduce((sum, { iterations }) => sum + iterations, 0);
  return columns(
    [...groups.values()].map(({ purge, runs }) => [paint.bold(runs.length === total && total > 1 ? `all ${total} runs` : runs.join(", ")), showPurge(purge, paint)]),
  );
}

/**
 * One execution: what it was, with the overrides it was run with, if any, then its permutation
 * table, or that it has no container runs.
 */
export function renderExecution(execution: ExecutionRecord, runs: ContainerRunRecord[], stored: StoredScores, paint: Paint = plain): string {
  const { executionId, testCase, task, startedAt, status, matrix, overrides } = execution;
  const summary = summariseExecution(execution, runs, stored);
  const header = labelled(
    [
      ["Execution", paint.bold(executionId)],
      ["Test case", paint.magenta(testCase)],
      ["Task", task],
      ["Started", minute(startedAt)],
      ["Status", paintStatus(status, paint)],
      ["Matrix", `${plural(matrix.permutations, "permutation")} × ${plural(matrix.iterations, "iteration")}`],
      ...(hasOverrides(overrides) ? [["Overrides", paint.yellow(showOverrides(overrides))] as [string, string]] : []),
      ...(runs.length === 0 ? [] : groupLine(summary, paint)),
    ],
    paint,
  );
  const body = runs.length === 0 ? [paint.dim("No container runs recorded.")] : permutationTable(summary, paint);
  return [...header, "", ...body].join("\n");
}

/** A recorded reply, after `label`, its later lines lined up under its first: its text, or why there's none. */
const showReply = (reply: Reply, paint: Paint, label = "") => {
  const lines = reply.outcome === "collected" ? reply.text.split("\n") : [paint.dim(`none  (${reply.reason})`)];
  return lines.map((line, i) => `  ${i === 0 ? paint.dim(label) : " ".repeat(label.length)}${line}`.trimEnd());
};

/** A container run's reply, or with several turns, each turn's, numbered from 1. */
const showReplies = ({ reply, turns }: ContainerRunRecord, paint: Paint) =>
  turns ? turns.flatMap((turn, i) => showReply(turn.reply, paint, `Turn ${i + 1}:  `)) : showReply(reply as Reply, paint);

/** How many of the last lines of an agent's stderr and result file a container run shows, if it didn't end cleanly. */
const TAIL_LINES = 20;

/** `label`, then the last TAIL_LINES lines of `text`, indented, if it has anything in it. */
function tailSection(label: string, text: string | null | undefined, paint: Paint): string[] {
  const lines = (text ?? "").trimEnd().split("\n");
  if (lines.join("").trim() === "") return [];
  const shown = lines.slice(-TAIL_LINES);
  const cut = lines.length - shown.length;
  return [paint.bold(label), ...(cut > 0 ? [paint.dim(`  … ${plural(cut, "line")} before`)] : []), ...shown.map((line) => `  ${line}`.trimEnd()), ""];
}

/** A file's size, or that there's none. */
const size = (text: string | null, paint: Paint) => (text === null ? paint.red("none") : plural(new TextEncoder().encode(text).length, "byte"));

/** What a run's metrics are scored for: the shown group's metrics, and its standing and scores. */
export type RunMetrics = { metrics: MetricDefinition[]; standing: RunStanding; scores?: RunScores };

/**
 * Each metric of the group shown, its stored value for `record`: its score, or why it has none.
 * An outdated run's are blank, saying why.
 */
function metricLines(record: ContainerRunRecord, { metrics, standing, scores }: RunMetrics, paint: Paint): string[] {
  const rows = metrics.map(({ measurement, metric, better, stat }) => {
    const label = paint.blue(metricHeader(measurement, { name: metric, ...(better === undefined ? {} : { better }) }));
    if (standing.outdated) return [label, paint.yellow(`outdated  (${standing.purged ? "scored under another metrics hash; purged, so it can't be remeasured" : "scored under another metrics hash, or never: remeasure or rescore it"})`)];
    const outcome = record.result[measurement]?.outcome;
    if (outcome === undefined || outcome.outcome !== "measured") return [label, paint.dim("no measure")];
    const value = scores?.values.find((v) => v.measurement === measurement && v.metric === metric);
    if (value === undefined) return [label, paint.dim("not scored")];
    // Booleans are stored as 1 and 0.
    if (value.outcome === "scored") return [label, showValue(STATS[stat as Stat] === "boolean" ? value.value === 1 : value.value, undefined, paint)];
    if (value.outcome === "notApplicable") return [label, paint.dim("not applicable")];
    return [label, paint.red(`score failed  (${value.message ?? ""})`)];
  });
  return rows.length === 0 ? [paint.dim("  none")] : columns(rows);
}

/**
 * The variables its agent container was given, a line each: its test case's `env`'s with their
 * values, then `secretEnv`'s names, then its harness's `requiredEnv`'s, as only their names were
 * recorded. Nothing if it was given none, or was recorded before they were.
 */
function environmentLines({ env = {}, secretEnv = [], harnessEnv = [] }: ContainerRunRecord, paint: Paint): string[] {
  const rows = [
    ...Object.entries(env).map(([name, value]) => [paint.dim(name), value]),
    ...secretEnv.map((name) => [paint.dim(name), paint.dim("secret, from the shell: not recorded")]),
    ...harnessEnv.map((name) => [paint.dim(name), paint.dim("the harness's, from the shell: not recorded")]),
  ];
  return rows.length === 0 ? [] : [paint.bold("Environment"), ...columns(rows), ""];
}

/**
 * The secrets found in its postrun image's files, a line each, by name, with where, and that a
 * pushed image has exposed them, or why its files couldn't be searched. Nothing if none was found.
 */
function secretLines({ secretsFound = [], secretSearchFailed }: ContainerRunRecord, paint: Paint): string[] {
  if (secretSearchFailed !== undefined) return [paint.bold("Secrets in its postrun image"), `  ${paint.yellow("not searched")}  ${paint.dim(`(${secretSearchFailed})`)}: it may hold one`, ""];
  if (secretsFound.length === 0) return [];
  const exposed = "Its postrun image holds these secrets' values in its files. If it was pushed, treat them as exposed, and rotate them.";
  return [paint.bold("Secrets in its postrun image"), ...columns(secretsFound.map((secret) => [paint.red(secret.name), secretFiles(secret)])), `  ${exposed}`, ""];
}

/**
 * One container run: where it sits, its parameters, how the agent ran, its reply if it was
 * recorded with one, each measure's stored value, starred if read with older collectors, and, given
 * its metrics, each metric's stored score.
 */
export function renderContainerRun(record: ContainerRunRecord, paint: Paint = plain, metrics?: RunMetrics): string {
  const { executionId, testCase, permutation, permutationHash, iteration, postrunImage, ranAt, parameters, harnessModel, execution, harnessResult, harnessStderr, reply, result } =
    record;
  const turnsRan = execution.turns === undefined ? [] : [["Turns", `${execution.turns.length} of ${record.turns?.length ?? "?"} ran`] as [string, string]];
  const names = Object.keys(result).toSorted();
  const exit = execution.abandoned !== undefined
    ? paint.yellow(agentEnd(execution, harnessResult))
    : execution.failedToStart !== undefined
    ? paint.red(`failed to start: ${execution.failedToStart}`)
    : execution.timedOut ? paint.red(`timed out after ${execution.timeoutSeconds}s`) : (execution.exitCode === 0 ? paint.green : paint.red)(String(execution.exitCode));
  return [
    ...labelled(
      [
        ["Container run", paint.bold(runName(record))],
        ["Execution", `${paint.bold(executionId)}  ${paint.dim(`(${testCase})`)}`],
        ["Permutation", `${permutation}  ${paint.dim(`(${abbreviateHash(permutationHash)})`)}, iteration ${iteration}`],
        ["Postrun image", paint.cyan(postrunImage)],
        ...(record.postrunPurge === undefined ? [] : [["Purged", paint.yellow(showPurge(record.postrunPurge, paint))] as [string, string]]),
        ["Ran at", minute(ranAt)],
      ],
      paint,
    ),
    "",
    paint.bold("Parameters"),
    ...columns(
      AXES.map((axis) => {
        const { name, parameterHash, resolved } = parameters[axis];
        return [
          paint.dim(axis),
          paint.magenta(name),
          paint.dim(abbreviateHash(parameterHash)),
          ...(resolved === undefined ? [] : [`${paint.dim("resolved")} ${paint.cyan(showResolved(resolved))}`]),
        ];
      }),
    ),
    "",
    ...environmentLines(record, paint),
    ...secretLines(record, paint),
    ...labelled(
      [
        ["Harness", `${harnessModel.harness} ${harnessModel.version}`],
        ["Model", harnessModel.model === undefined ? harnessModel.modelId : `${harnessModel.model}  ${paint.dim(`(${harnessModel.modelId})`)}`],
        ["Duration", duration(execution.finishedAt - execution.startedAt)],
        ["Exit", exit],
        ...turnsRan,
        ["Result file", size(harnessResult, paint)],
        ...(harnessStderr === undefined ? [] : [["Stderr", size(harnessStderr, paint)] as [string, string]]),
      ],
      paint,
    ),
    "",
    ...(endedCleanly(execution, harnessResult)
      ? []
      : [...tailSection("Stderr", harnessStderr, paint), ...tailSection("Result file", harnessResult, paint)]),
    ...(reply === undefined ? [] : [paint.bold("Reply"), ...showReplies(record, paint), ""]),
    ...(record.tokenCosts === undefined ? [] : [paint.bold("Token costs"), ...tokenCostLines(record.tokenCosts, paint), ""]),
    paint.bold("Measures"),
    ...(names.length === 0
      ? [paint.dim("  none")]
      : columns(names.map((name) => [paint.blue(`${name}${metrics?.standing.olderCollectors === undefined ? "" : paint.yellow("*")}`), showOutcome(result[name]!.outcome, paint)]))),
    ...(metrics?.standing.olderCollectors === undefined ? [] : [`  ${paint.yellow("*")} ${collectorsText(metrics.standing.olderCollectors, paint)}: remeasure it to read the latest`]),
    ...(metrics === undefined ? [] : ["", paint.bold("Metrics"), ...metricLines(record, metrics, paint)]),
  ].join("\n");
}

/** Prints `message` as an error, with exit code 1. */
function fail(services: Out, message: string): void {
  services.displayer.printError(message);
  services.io.setExitCode(1);
}

/**
 * The store's scores of `execution`'s runs, and how its task's runs compare, showing the group whose
 * metrics hash is, or starts with, `metricsHash`, or else the newest.
 */
export async function storedScoresOf(store: Pick<RunDataStore, "scoresOf" | "comparisonOf">, execution: ExecutionRecord, metricsHash?: string): Promise<StoredScores> {
  const scores = await store.scoresOf(execution.executionId);
  let comparison = await store.comparisonOf(execution.task);
  const wanted = metricsHash === undefined ? undefined : comparison.groups.find((g) => g.metricsHash.startsWith(metricsHash))?.metricsHash;
  if (wanted !== undefined && wanted !== comparison.shown) comparison = await store.comparisonOf(execution.task, wanted);
  return { comparison, scores };
}

type ShowOptions = { dataDir?: string; json?: boolean; metricsHash?: string };

/**
 * Shows execution `executionId`, or its container run `containerRun`. The store is in `dataDir`, or
 * the one the config names of the nearest `.thunderjar/` folder in `cwd` or above it. Its metrics
 * are the store's, of the group `metricsHash` names, or the newest.
 */
async function show(services: Out, cwd: string, executionId: string, containerRun: string | undefined, { dataDir, json = false, metricsHash }: ShowOptions): Promise<void> {
  const root = dataDir === undefined ? await findThunderjarRoot(services, cwd) : undefined;
  const { runDataStore: store } = services;
  let execution: ExecutionRecord | undefined;
  let runs: ContainerRunRecord[];
  let stored: StoredScores;
  try {
    execution = await store.getExecution(executionId);
    if (!execution) return fail(services, `No execution ${executionId} recorded. List them with \`thunderjar executions\`.`);
    runs = await store.containerRunsOf(executionId);
    stored = await storedScoresOf(store, execution, metricsHash);
  } catch (error) {
    if (!(error instanceof RunDataStoreError)) throw error;
    return fail(services, `Can't read ${displayPath(cwd, error.path)}: ${error.message}`);
  }
  if (metricsHash !== undefined && !stored.comparison.groups.some((g) => g.metricsHash.startsWith(metricsHash))) {
    return fail(services, `Task ${execution.task} has no runs scored under metrics hash ${metricsHash}.`);
  }

  if (containerRun === undefined) {
    if (json) services.displayer.printJson(summariseExecution(execution, runs, stored));
    else services.displayer.print(renderExecution(execution, runs, stored, services.displayer.paint()));
    return;
  }
  const record = runs.find((run) => runName(run) === containerRun || run.postrunImage === containerRun);
  if (!record) return fail(services, `Execution ${executionId} has no container run ${containerRun}.`);
  if (json) return services.displayer.printJson(record);
  const scores = stored.scores.find((s) => s.containerRunId === containerRunId(record));
  const metrics: RunMetrics = { metrics: stored.comparison.metrics, standing: runStanding(record, scores, stored.comparison), ...(scores === undefined ? {} : { scores }) };
  services.displayer.print(renderContainerRun(record, services.displayer.paint(), metrics));
}

export function createShowCommand(services: Services): Command {
  return new Command("show")
    .description(
      "Show an execution's recorded results: a row per permutation, with each metric aggregated across its iterations by its statistic, from the scores in the store, of the task's newest group of runs that compare. Runs outside it are outdated: their metrics are left out. Given a container run, show that one iteration instead: its parameters, how the agent ran, each measure's stored value, and each metric's score.",
    )
    .argument("<execution>", "the execution's ID, as listed by `thunderjar executions`")
    .argument("[container run]", "one of its container runs, as `<permutation>-<iteration>`, e.g. `1-1`, or its postrun image")
    .addOption(dataDirOption())
    .option("--json", "print it as JSON: an execution's summary, with each permutation's metrics, or a container run's record")
    .option("--metrics-hash <hash>", "show the metrics of the task's runs scored under this complete metrics hash, or a prefix of it, rather than the newest")
    .action(
      reportingConfigErrors(services, async (executionId: string, containerRun: string | undefined, options: ShowOptions) => {
        await show(services, services.env.cwd, executionId, containerRun, options);
      }),
    );
}
