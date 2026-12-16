// The viewer: a list of executions, a list of tasks, one execution's container runs, and a task's
// page. Routed by the URL's hash, `#/`, `#/tasks` (with its view and open tasks, e.g.
// `?view=detailed&open=a,b`), `#/executions/<ID>`, `#/task/<task>` (its groupings) or
// `#/task/<task>/compare?…` (a comparison of some of them), so the server only ever serves one page. Lists are paged, and hovering a
// link loads what it leads to, so the click usually finds it loaded.
import { Fragment, useEffect, useState } from "react";
import type { ContainerRunRecord, ExecutionRecord, RecordedMeasure } from "../../../../store/runDataStore.ts";
import { agentEnd, dollars, duration, knownCost, plural, type RunTotals, runTotals, showStat, thousands, totalTokens } from "../../../format.ts";
import { abbreviateHash, type Axis } from "../../../../config/permutations.ts";
import type { AggregatedMetric } from "../../../../execution/aggregate.ts";
import type { ExecutionSummary, PermutationSummary, Spread } from "../../../../execution/executionSummary.ts";
import type { ExecutionPage, ExecutionsQuery, ExecutionSummary as ExecutionListItem } from "../view.ts";
import { usePrefetch } from "./dataSource.ts";
import { Pending, useLoaded } from "./loaded.tsx";
import { parseTasksQuery, tasksHash, type TasksState } from "./tasks.ts";
import { TaskPage } from "./TaskPage.tsx";
import { ComparePage } from "./ComparePage.tsx";
import { ProjectSelector } from "./ProjectSelector.tsx";
import { matrixShape } from "./matrixShape.ts";
import { type SortColumn, useSortable } from "./sortable.tsx";
import { AXIS_LABELS, axisStyle, DISPLAY_AXES, inDisplayOrder, LocalTime, Pill } from "./taskParts.tsx";
import { type Variant, variantKey } from "./groupings.ts";

/** How many executions a page lists. */
export const PAGE_SIZE = 25;
/** How many of a task's executions its row lists at a time. */
export const TASK_PAGE_SIZE = 10;

function useHash(): string {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const onChange = () => setHash(location.hash);
    addEventListener("hashchange", onChange);
    return () => removeEventListener("hashchange", onChange);
  }, []);
  return hash;
}

export function Status({ status }: { status: ExecutionRecord["status"] }) {
  return <span className={`status-${status}`}>{status}</span>;
}

/** How many container runs ended cleanly: green if all did, orange if some, red if none. */
export function CleanRuns({ totals: { runs, clean } }: { totals: RunTotals }) {
  if (clean === undefined || runs === 0) return <span className="muted">—</span>;
  const tone = clean === runs ? "all" : clean === 0 ? "none" : "some";
  return <span className={`clean-${tone}`} title="Container runs that ended cleanly">{clean}/{runs}</span>;
}

/** A link to an execution's page, which loads that page when hovered or focused. */
function ExecutionLink({ id }: { id: string }) {
  const prefetch = usePrefetch();
  const warm = () => prefetch((source) => source.getExecution(id));
  return (
    <a href={`#/executions/${encodeURIComponent(id)}`} onMouseEnter={warm} onFocus={warm}>
      <code>{id}</code>
    </a>
  );
}

/** Previous and next controls for `page` (from 0) of `total` items, `size` a page. Hovering one loads its page. */
export function Pager({ page, size, total, onPage, prefetchPage }: { page: number; size: number; total: number; onPage: (page: number) => void; prefetchPage?: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / size));
  if (pages === 1) return null;
  const button = (to: number, label: string) => (
    <button
      type="button"
      className="link"
      disabled={to < 0 || to >= pages}
      onClick={(e) => {
        e.stopPropagation();
        onPage(to);
      }}
      onMouseEnter={() => to >= 0 && to < pages && prefetchPage?.(to)}
    >
      {label}
    </button>
  );
  return (
    <p className="controls muted pager">
      {button(page - 1, "← Previous")} · Page {page + 1} of {pages} ({total}) · {button(page + 1, "Next →")}
    </p>
  );
}

/** How long an execution took, or a dash if it hasn't ended. Its JSON may have `finishedAt: null`. */
const executionDuration = ({ startedAt, finishedAt }: ExecutionRecord) =>
  !finishedAt ? "—" : duration(Date.parse(finishedAt) - Date.parse(startedAt));

/** A total, starred with how many runs it covers if that leaves any out, or a dash if it covers none. */
function Total({ value, covered, runs }: { value: string | undefined; covered: number; runs: number }) {
  if (value === undefined) return <span className="muted">—</span>;
  if (covered === runs) return <>{value}</>;
  return <span title={`Of the ${covered} of ${runs} runs that reported it`}>{value}*</span>;
}

function TokensTotal({ totals }: { totals: RunTotals }) {
  return <Total value={totals.tokens === undefined ? undefined : thousands(totals.tokens)} covered={totals.withTokens} runs={totals.runs} />;
}

function CostTotal({ totals }: { totals: RunTotals }) {
  return <Total value={totals.costUsd === undefined ? undefined : dollars(totals.costUsd)} covered={totals.withCost} runs={totals.runs} />;
}

/** A dash, explained on hover, for a run without tokens or a cost. */
const Missing = ({ why }: { why: string }) => (
  <span className="muted" title={why}>
    —
  </span>
);

/** Why a run has no tokens. */
function noTokens({ tokenCosts }: ContainerRunRecord): string {
  if (tokenCosts === undefined) return "Not recorded: the run predates token costs";
  if (tokenCosts.outcome === "unavailable") return `Not reported (${tokenCosts.reason})`;
  return "Not reported";
}

/** Why a run has no cost it can be trusted for. */
function noCost(run: ContainerRunRecord): string {
  if (run.tokenCosts?.outcome !== "collected") return noTokens(run);
  if (run.tokenCosts.models.some(({ costBasis }) => costBasis === "unknown")) return "Not reported: the harness's price table doesn't know the model";
  return "Not reported by the harness";
}

function TokensCell({ run }: { run: ContainerRunRecord }) {
  const tokens = totalTokens(run.tokenCosts);
  return <td>{tokens === undefined ? <Missing why={noTokens(run)} /> : thousands(tokens)}</td>;
}

function CostCell({ run }: { run: ContainerRunRecord }) {
  const cost = knownCost(run.tokenCosts);
  return <td>{cost === undefined ? <Missing why={noCost(run)} /> : dollars(cost)}</td>;
}

/** The ratio of a run total's container runs that ended cleanly, or undefined if unknown. */
const cleanShare = ({ clean, runs }: RunTotals) => (clean === undefined || runs === 0 ? undefined : clean / runs);

/** How the executions tables sort by each of their columns. */
const EXECUTION_COLUMNS: Record<string, SortColumn<ExecutionListItem>> = {
  execution: { value: (e) => e.executionId, first: 1 },
  testCase: { value: (e) => e.testCase, first: 1 },
  task: { value: (e) => e.task, first: 1 },
  started: { value: (e) => e.startedAt },
  matrix: { value: (e) => e.matrix.permutations * e.matrix.iterations },
  duration: { value: (e) => (e.finishedAt ? Date.parse(e.finishedAt) - Date.parse(e.startedAt) : undefined) },
  tokens: { value: (e) => e.totals.tokens },
  cost: { value: (e) => e.totals.costUsd },
  status: { value: (e) => e.status, first: 1 },
  clean: { value: (e) => cleanShare(e.totals) },
};

/**
 * An execution's matrix in shorthand, e.g. `2 code states × 3 prompts × 10`, each axis in its
 * colour, with every axis's size in its tooltip.
 */
function Matrix({ matrix }: { matrix: ExecutionRecord["matrix"] }) {
  const { varying, iterations, title } = matrixShape(matrix);
  const axes = varying.map(({ axis, label }) => (
    <span key={label} className="matrix-axis" style={axis ? axisStyle(axis) : undefined}>
      {label}
    </span>
  ));
  const parts = [...(axes.length > 0 ? axes : [<span key="single" className="muted">single</span>]), <span key="iterations">{iterations}</span>];
  return (
    <span className="matrix" title={title}>
      {parts.map((part, i) => (
        <Fragment key={part.key}>
          {i > 0 && <span className="times">×</span>}
          {part}
        </Fragment>
      ))}
    </span>
  );
}

/** A table of executions, each linking to its page, sorted by the column clicked. */
function ExecutionsTable({ executions }: { executions: ExecutionListItem[] }) {
  const { sorted, heading } = useSortable(executions, EXECUTION_COLUMNS);
  return (
    <table>
      <thead>
        <tr>
          {heading("execution", "Execution")}
          {heading("testCase", "Test case")}
          {heading("task", "Task")}
          {heading("started", "Started")}
          {heading("matrix", "Matrix")}
          {heading("duration", "Duration")}
          {heading("tokens", "Tokens")}
          {heading("cost", "Cost")}
          {heading("status", "Status")}
          {heading("clean", "Clean runs")}
        </tr>
      </thead>
      <tbody>
        {sorted.map((e) => (
          <tr key={e.executionId}>
            <td>
              <ExecutionLink id={e.executionId} />
            </td>
            <td>{e.testCase}</td>
            <td>{e.task}</td>
            <td>
              <LocalTime iso={e.startedAt} />
            </td>
            <td>
              <Matrix matrix={e.matrix} />
            </td>
            <td>{executionDuration(e)}</td>
            <td>
              <TokensTotal totals={e.totals} />
            </td>
            <td>
              <CostTotal totals={e.totals} />
            </td>
            <td>
              <Status status={e.status} />
            </td>
            <td>
              <CleanRuns totals={e.totals} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const executionsPage = (page: number, size = PAGE_SIZE, task?: string): ExecutionsQuery => ({ offset: page * size, limit: size, ...(task !== undefined && { task }) });

/** The page, from 0, in the Executions tab's hash query, e.g. `?page=2` for the second. */
export const parsePage = (query: string) => Math.max(0, (Number(new URLSearchParams(query).get("page")) || 1) - 1);

export function Executions({ query = "" }: { query?: string }) {
  const page = parsePage(query);
  const prefetch = usePrefetch();
  const loaded = useLoaded((source) => source.listExecutions(executionsPage(page)), `executions:${page}`);
  return (
    <>
      <h1>Executions</h1>
      <Pending loaded={loaded}>
        {({ items, total }) =>
          total === 0 ? (
            <p className="muted">No executions recorded.</p>
          ) : (
            <>
              <div className="card">
                <ExecutionsTable executions={items} />
              </div>
              <Pager
                page={page}
                size={PAGE_SIZE}
                total={total}
                onPage={(to) => (location.hash = to === 0 ? "#/" : `#/?page=${to + 1}`)}
                prefetchPage={(to) => prefetch((source) => source.listExecutions(executionsPage(to)))}
              />
            </>
          )
        }
      </Pending>
    </>
  );
}

/** A measure's value, or why it has none. */
function measureText({ outcome }: RecordedMeasure): string {
  if (outcome.outcome === "measured") return JSON.stringify(outcome.data);
  if (outcome.outcome === "skipped") return `skipped${outcome.reason === undefined ? "" : `: ${outcome.reason}`}`;
  return `errored: ${outcome.error.message}`;
}

function MeasureCell({ measure, span, outdated }: { measure: RecordedMeasure | undefined; span: number; outdated?: boolean }) {
  if (outdated) {
    return (
      <td className="measure" colSpan={span} title="Scored under another metrics hash, or never: not compared with the runs shown">
        outdated
      </td>
    );
  }
  const text = measure === undefined ? "" : measureText(measure);
  return (
    <td className="measure" colSpan={span}>
      {text}
    </td>
  );
}

/** How a run stands against the group of metrics shown, from its permutation's summary. */
export type RunMarks = { outdated: boolean; purged: boolean; olderCollectors?: { collectorsVersion?: number; highest: number } };

/** `run`'s marks, as `summary` lists them. */
export function marksOf(summary: PermutationSummary, run: ContainerRunRecord): RunMarks {
  const name = `${run.permutation}-${run.iteration}`;
  const older = summary.olderCollectors.find((o) => o.run === name);
  return {
    outdated: summary.outdated.some((o) => o.run === name),
    purged: run.postrunPurge !== undefined,
    ...(older === undefined ? {} : { olderCollectors: { ...(older.collectorsVersion === undefined ? {} : { collectorsVersion: older.collectorsVersion }), highest: older.highest } }),
  };
}

/** A run's name, with a `purged` badge, and an asterisk if it read older collectors. */
export function RunName({ name, marks }: { name: string; marks: RunMarks }) {
  const older = marks.olderCollectors;
  return (
    <>
      {name}
      {older !== undefined && (
        <span
          className="older-collectors"
          title={`Measured with collectors ${older.collectorsVersion === undefined ? "of an unknown version" : `v${older.collectorsVersion}`}; its harness's latest are v${older.highest}. Remeasure it to read the latest.`}
        >
          *
        </span>
      )}
      {marks.purged && (
        <span className="badge" title={marks.outdated ? "Its postrun image was purged, so it can't be remeasured: it stays outdated" : "Its postrun image was purged: its measures count, but can't be retaken"}>
          purged
        </span>
      )}
      {marks.outdated && (
        <span className="badge" title="Scored under another metrics hash, or never: left out of the metrics shown">
          outdated
        </span>
      )}
    </>
  );
}

/** `run`'s variant of `axis`, as a pill shows it: its name and hash, and for harnessModel its model ID. */
function runVariant(run: ContainerRunRecord, axis: Axis): Variant {
  const { name, parameterHash } = run.parameters[axis];
  const modelId = axis === "harnessModel" ? run.harnessModel.modelId : undefined;
  return { axis, name, hash: parameterHash, ...(modelId === undefined ? {} : { modelId }), key: variantKey(name, parameterHash, modelId) };
}

/** Each distinct variant of `axis` among `runs`. */
const variantsIn = (runs: readonly ContainerRunRecord[], axis: Axis): Variant[] => [...new Map(runs.map((run) => runVariant(run, axis)).map((v) => [v.key, v])).values()];

/** A parameter's column heading: its label, in its colour, with its dot. */
const AxisHeading = ({ axis }: { axis: Axis }) => (
  <span className="axis-header" style={axisStyle(axis)}>
    {AXIS_LABELS[axis]}
  </span>
);

/** A value, with a smaller line beneath it if there is one. */
function Cell({ text, detail, title, className }: { text: React.ReactNode; detail?: string; title?: string; className?: string }) {
  return (
    <td className={className} title={title}>
      {text}
      {detail !== undefined && <span className="detail">{detail}</span>}
    </td>
  );
}

/** A spread's mean, with its range beneath if its values differ, and how many runs it covers if not all. */
function SpreadCell({ spread, iterations, show, missing }: { spread: Spread | undefined; iterations: number; show: (n: number) => string; missing: string }) {
  if (spread === undefined) return <Cell text={<Missing why={missing} />} />;
  const range = spread.min === spread.max ? undefined : `${show(spread.min)}–${show(spread.max)}`;
  const of = spread.of < iterations ? `of ${spread.of}/${iterations} runs` : undefined;
  return <Cell text={show(spread.mean)} detail={[range, of].filter(Boolean).join(" · ") || undefined} />;
}

/** How a permutation's agents ended: `5/5 done`, or `4 done · 1 exited 1`. */
const agentText = ({ agent, iterations }: PermutationSummary) =>
  agent.length === 1 ? `${agent[0]!.runs}/${iterations} ${agent[0]!.end}` : agent.map(({ end, runs }) => `${runs} ${end}`).join(" · ");

/** One metric's statistic, starred if it leaves an iteration out. */
function MetricCell({ metric, iterations }: { metric: AggregatedMetric | undefined; iterations: number }) {
  if (metric === undefined || metric.value === undefined) return <Cell text={<Missing why="No iteration has a score for it" />} />;
  const partial = metric.applicable < iterations;
  return (
    <Cell
      className="measure"
      text={`${showStat(metric.stat, metric.value, metric.applicable)}${partial ? "*" : ""}`}
      title={partial ? `Of the ${metric.applicable} of ${iterations} iterations with a score for it` : undefined}
    />
  );
}

export type Columns = { axes: Axis[]; measurements: ExecutionSummary["measurements"] };

/**
 * One container run's row: a measure's recorded value spans its measurement's metrics. An outdated
 * run's are blank, its costs and timings shown.
 */
export function RunRow({ run, columns, nested, marks }: { run: ContainerRunRecord; columns: Columns; nested?: boolean; marks: RunMarks }) {
  return (
    <tr className={[nested ? "iteration" : "", marks.outdated ? "outdated" : ""].filter(Boolean).join(" ") || undefined}>
      <td>
        <RunName name={`${run.permutation}-${run.iteration}`} marks={marks} />
      </td>
      {columns.axes.map((axis) =>
        nested ? (
          <td key={axis} />
        ) : (
          <td key={axis} className="pill-cell">
            <Pill axis={axis} variants={[runVariant(run, axis)]} />
          </td>
        ),
      )}
      <td>{duration(run.execution.finishedAt - run.execution.startedAt)}</td>
      <td className="agent">{agentEnd(run.execution, run.harnessResult)}</td>
      <TokensCell run={run} />
      <CostCell run={run} />
      {columns.measurements.map(({ name, metrics }) => (
        <MeasureCell key={name} measure={run.result[name]} span={metrics.length} outdated={marks.outdated} />
      ))}
    </tr>
  );
}

/** A permutation as one row, its iterations aggregated, which expands to show each of them. */
function PermutationRows({
  summary,
  runs,
  columns,
  open,
  onToggle,
}: {
  summary: PermutationSummary;
  runs: ContainerRunRecord[];
  columns: Columns;
  open: boolean;
  onToggle: () => void;
}) {
  const { permutation, parameters, iterations, measures } = summary;
  if (parameters === undefined) {
    return (
      <tr>
        <td>{permutation}</td>
        <td colSpan={99} className="muted">
          No container runs recorded.
        </td>
      </tr>
    );
  }
  return (
    <>
      <tr className={`permutation${open ? " open" : ""}`} onClick={onToggle} aria-expanded={open}>
        <Cell
          text={
            <>
              <span className="chevron">▶</span> {permutation}
              {summary.olderCollectors.length > 0 && (
                <span className="older-collectors" title={`${plural(summary.olderCollectors.length, "run")} measured with older collectors than their harness's latest`}>
                  *
                </span>
              )}
            </>
          }
          detail={[plural(iterations, "iteration"), summary.outdated.length > 0 ? `${summary.outdated.length} outdated` : undefined].filter(Boolean).join(" · ")}
        />
        {columns.axes.map((axis) => (
          <td key={axis} className="pill-cell">
            {runs.length > 0 ? <Pill axis={axis} variants={variantsIn(runs, axis)} /> : parameters[axis]}
          </td>
        ))}
        <SpreadCell spread={summary.durationMs} iterations={iterations} show={duration} missing="" />
        <Cell className="agent" text={agentText(summary)} />
        <SpreadCell spread={summary.tokens} iterations={iterations} show={thousands} missing="Not reported" />
        <SpreadCell spread={summary.costUsd} iterations={iterations} show={dollars} missing="Not reported" />
        {columns.measurements.flatMap(({ name, metrics }) =>
          metrics.map((metric) => <MetricCell key={`${name}-${metric.name}`} metric={measures[name]?.metrics[metric.name]} iterations={iterations} />),
        )}
      </tr>
      {open && runs.map((run) => <RunRow key={run.iteration} run={run} columns={columns} nested marks={marksOf(summary, run)} />)}
    </>
  );
}

/**
 * Which group of the task's runs the metrics are of: those scored under one complete metrics hash
 * compare. A choice when the task has more than one.
 */
export function MetricsGroupPicker({ summary, onPick }: { summary: ExecutionSummary; onPick: (metricsHash: string) => void }) {
  const { metricsHash, groups } = summary;
  if (metricsHash === undefined) return <p className="muted">No metrics: the task's runs were never scored. Score them with <code>thunderjar rescore {summary.execution.task}</code>.</p>;
  const outdated = summary.permutations.reduce((n, p) => n + p.outdated.length, 0);
  return (
    <p className="muted">
      Metrics of the runs scored under{" "}
      {groups.length > 1 ? (
        <select value={metricsHash} onChange={(e) => onPick(e.target.value)} aria-label="Metrics hash">
          {groups.map((g, i) => (
            <option key={g.metricsHash} value={g.metricsHash}>
              {abbreviateHash(g.metricsHash)} · {plural(g.runs, "run")}
              {i === 0 ? " · newest" : ""}
            </option>
          ))}
        </select>
      ) : (
        <code>{abbreviateHash(metricsHash)}</code>
      )}
      {outdated > 0 && ` · ${plural(outdated, "run")} of this execution outdated: left out`}
    </p>
  );
}

/** How the permutations table sorts by each of its columns, given its measurements. */
function permutationColumns(measurements: ExecutionSummary["measurements"]): Record<string, SortColumn<PermutationSummary>> {
  return {
    run: { value: (p) => p.permutation, first: 1 },
    ...Object.fromEntries(DISPLAY_AXES.map((axis) => [axis, { value: (p: PermutationSummary) => p.parameters?.[axis], first: 1 as const }])),
    duration: { value: (p) => p.durationMs?.mean },
    agent: { value: (p) => (p.parameters === undefined ? undefined : agentText(p)), first: 1 },
    tokens: { value: (p) => p.tokens?.mean },
    cost: { value: (p) => p.costUsd?.mean },
    ...Object.fromEntries(
      measurements.flatMap(({ name, metrics }) => metrics.map((metric) => [`${name}.${metric.name}`, { value: (p: PermutationSummary) => p.measures[name]?.metrics[metric.name]?.value }])),
    ),
  };
}

/**
 * One execution's permutations, aggregated as `show` does, sorted by the column clicked. The
 * parameters they all share are shown above, as pills, not as columns.
 */
export function Permutations({ summary, containerRuns }: ExecutionPage) {
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set());
  const { commonParameters, measurements, permutations } = summary;
  const common = new Set(commonParameters.map(({ axis }) => axis));
  const axes = DISPLAY_AXES.filter((axis) => !common.has(axis));
  const columns: Columns = { axes, measurements };
  const { sorted, heading } = useSortable(permutations, permutationColumns(measurements));
  const all = permutations.filter(({ iterations }) => iterations > 0).map(({ permutation }) => permutation);
  const toggle = (permutation: number) =>
    setOpen((current) => {
      const next = new Set(current);
      if (!next.delete(permutation)) next.add(permutation);
      return next;
    });

  return (
    <>
      <div className="controls-row">
        {common.size > 0 && (
          <>
            <span className="muted">Same in every permutation:</span>
            {inDisplayOrder([...common]).map((axis) => (
              <Pill key={axis} axis={axis} variants={variantsIn(containerRuns, axis)} />
            ))}
          </>
        )}
        <span className="spacer" />
        <button type="button" className="link" onClick={() => setOpen(new Set(all))}>
          Expand all
        </button>
        <button type="button" className="link" onClick={() => setOpen(new Set())}>
          Collapse all
        </button>
      </div>
      <div className="card">
      <table>
        <thead>
          <tr>
            {heading("run", "Run", { rowSpan: 2 })}
            {axes.map((axis) => (
              <Fragment key={axis}>{heading(axis, <AxisHeading axis={axis} />, { rowSpan: 2, "aria-label": AXIS_LABELS[axis] })}</Fragment>
            ))}
            {heading("duration", "Duration", { rowSpan: 2 })}
            {heading("agent", "Agent", { rowSpan: 2 })}
            {heading("tokens", "Tokens", { rowSpan: 2 })}
            {heading("cost", "Cost", { rowSpan: 2 })}
            {measurements.map(({ name, metrics }) => (
              <th key={name} colSpan={metrics.length} className="measurement">
                {name}
              </th>
            ))}
          </tr>
          <tr>
            {measurements.flatMap(({ name, metrics }) =>
              metrics.map((metric) => (
                <Fragment key={`${name}-${metric.name}`}>
                  {heading(`${name}.${metric.name}`, `${metric.name}${metric.better === "higher" ? " ↑" : metric.better === "lower" ? " ↓" : ""}`, {
                    className: "method",
                    title: `${name}.${metric.name}, by ${metric.stat}`,
                  })}
                </Fragment>
              )),
            )}
          </tr>
        </thead>
        <tbody>
          {sorted.map((permutation) => (
            <PermutationRows
              key={permutation.permutation}
              summary={permutation}
              runs={containerRuns.filter((run) => run.permutation === permutation.permutation)}
              columns={columns}
              open={open.has(permutation.permutation)}
              onToggle={() => toggle(permutation.permutation)}
            />
          ))}
        </tbody>
      </table>
      </div>
    </>
  );
}

/** A figure on an execution's page, e.g. its duration, with its label above. */
function Stat({ label, value, title }: { label: string; value: React.ReactNode; title?: string }) {
  return (
    <div className="stat" title={title}>
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
    </div>
  );
}

export function Execution({ id }: { id: string }) {
  const [metricsHash, setMetricsHash] = useState<string | undefined>(undefined);
  const loaded = useLoaded((source) => source.getExecution(id, metricsHash), `${id}:${metricsHash ?? ""}`);
  return (
    <>
      <p className="crumb">
        <a href="#/">← Executions</a>
      </p>
      <Pending loaded={loaded}>
        {(page) => {
          const { execution } = page.summary;
          const totals = runTotals(page.containerRuns);
          return (
            <>
              <h1>
                {execution.testCase} <Status status={execution.status} />
              </h1>
              <p className="page-meta">
                <span>
                  Started <LocalTime iso={execution.startedAt} />
                </span>
                <span>
                  Task <a href={`#/task/${encodeURIComponent(execution.task)}`}>{execution.task}</a>
                </span>
                <code>{execution.executionId}</code>
              </p>
              <div className="stats">
                <Stat label="Duration" value={executionDuration(execution)} />
                <Stat label="Matrix" value={<Matrix matrix={execution.matrix} />} />
                <Stat label="Clean runs" value={<CleanRuns totals={totals} />} />
                <Stat label="Tokens" value={<TokensTotal totals={totals} />} />
                <Stat label="Cost" value={<CostTotal totals={totals} />} />
              </div>
              {page.containerRuns.length === 0 ? (
                <p className="muted">No container runs recorded.</p>
              ) : (
                <>
                  <MetricsGroupPicker summary={page.summary} onPick={setMetricsHash} />
                  <Permutations {...page} />
                </>
              )}
            </>
          );
        }}
      </Pending>
    </>
  );
}

/** A task's executions, briefly: each one's ID, start time, status, clean runs and matrix. */
function TaskExecutionsTable({ executions }: { executions: ExecutionListItem[] }) {
  const { sorted, heading } = useSortable(executions, EXECUTION_COLUMNS);
  return (
    <table>
      <thead>
        <tr>
          {heading("execution", "Execution")}
          {heading("started", "Started")}
          {heading("status", "Status")}
          {heading("clean", "Clean runs")}
          {heading("matrix", "Matrix")}
        </tr>
      </thead>
      <tbody>
        {sorted.map((e) => (
          <tr key={e.executionId}>
            <td>
              <ExecutionLink id={e.executionId} />
            </td>
            <td>
              <LocalTime iso={e.startedAt} />
            </td>
            <td>
              <Status status={e.status} />
            </td>
            <td>
              <CleanRuns totals={e.totals} />
            </td>
            <td>
              <Matrix matrix={e.matrix} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** A page at a time of `task`'s executions, newest first. */
function TaskExecutions({ task }: { task: string }) {
  const [page, setPage] = useState(0);
  const prefetch = usePrefetch();
  const loaded = useLoaded((source) => source.listExecutions(executionsPage(page, TASK_PAGE_SIZE, task)), `${task}:${page}`);
  return (
    <Pending loaded={loaded}>
      {({ items, total }) => (
        <>
          <TaskExecutionsTable executions={items} />
          <Pager
            page={page}
            size={TASK_PAGE_SIZE}
            total={total}
            onPage={setPage}
            prefetchPage={(to) => prefetch((source) => source.listExecutions(executionsPage(to, TASK_PAGE_SIZE, task)))}
          />
        </>
      )}
    </Pending>
  );
}

/** A task's details: its description, from the project's config. */
function TaskDetail({ task }: { task: string }) {
  const loaded = useLoaded((source) => source.getTask(task), task);
  return (
    <>
      <Pending loaded={loaded}>
        {({ description }) =>
          description === undefined ? <p className="task-description muted">No description.</p> : <p className="task-description">{description}</p>
        }
      </Pending>
      {/* A placeholder for more of the task's details. */}
      <div className="task-detail" />
    </>
  );
}

/**
 * The tasks, each with how many executions ran it, sorted by the column clicked. A row opens its
 * task's groupings; its caret, a button of its own, lists the task's executions in place.
 */
function TasksTable({ tasks, open, detailed, onToggle }: { tasks: { task: string; executions: number }[]; open: ReadonlySet<string>; detailed: boolean; onToggle: (task: string) => void }) {
  const prefetch = usePrefetch();
  const { sorted, heading } = useSortable(tasks, { task: { value: (t) => t.task, first: 1 }, executions: { value: (t) => t.executions } });
  return (
    <div className="card">
      <table className="tasks">
        <thead>
          <tr>
            <th className="expand-cell">
              <span className="expand" aria-hidden />
            </th>
            {heading("task", "Task")}
            {heading("executions", "Executions", { className: "num" })}
          </tr>
        </thead>
        <tbody>
          {sorted.map(({ task, executions }) => {
            const href = `#/task/${encodeURIComponent(task)}`;
            return (
              <Fragment key={task}>
                <tr className={`task-row${open.has(task) ? " open" : ""}`} onClick={() => (location.hash = href)}>
                  <td className="expand-cell">
                    <button
                      type="button"
                      className="expand"
                      aria-expanded={open.has(task)}
                      aria-label={`${open.has(task) ? "Hide" : "Show"} the executions of ${task}`}
                      title={`${open.has(task) ? "Hide" : "Show"} its executions`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggle(task);
                      }}
                      onMouseEnter={() => !open.has(task) && prefetch((source) => source.listExecutions(executionsPage(0, TASK_PAGE_SIZE, task)))}
                    >
                      {open.has(task) ? "▾" : "▸"}
                    </button>
                  </td>
                  <td>
                    <a href={href} className="task-name" onClick={(e) => e.stopPropagation()}>
                      {task}
                    </a>
                    {detailed && <TaskDetail task={task} />}
                  </td>
                  <td className="num">{executions}</td>
                </tr>
                {open.has(task) && (
                  <tr className="nested">
                    <td colSpan={3}>
                      <TaskExecutions task={task} />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Each distinct task, and how many executions ran it, which expands to list them. */
export function Tasks({ query }: { query: string }) {
  const loaded = useLoaded((source) => source.listTasks(), "tasks");
  // Kept in the URL, so a reload or a shared link shows the same. Replaced, not pushed, so Back
  // leaves the tab rather than undoing each click.
  const { detailed, open } = parseTasksQuery(query);
  const update = (state: TasksState) => location.replace(tasksHash(state));
  const _setDetailed = (detailed: boolean) => update({ detailed, open });
  const toggle = (task: string) => {
    const next = new Set(open);
    if (!next.delete(task)) next.add(task);
    update({ detailed, open: next });
  };
  return (
    <>
      <h1>Tasks</h1>
      {/* <p className="controls muted">
        <label>
          <input type="radio" name="density" checked={!detailed} onChange={() => setDetailed(false)} /> Compact
        </label>{" "}
        <label>
          <input type="radio" name="density" checked={detailed} onChange={() => setDetailed(true)} /> Detailed
        </label>
      </p> */}
      <Pending loaded={loaded}>
        {(tasks) =>
          tasks.length === 0 ? (
            <p className="muted">No executions recorded.</p>
          ) : (
            <TasksTable tasks={tasks} open={open} detailed={detailed} onToggle={toggle} />
          )
        }
      </Pending>
    </>
  );
}

export type Tab = "executions" | "tasks";

/** The tab links. With `onSelect`, a click calls it instead of following the link, e.g. in a story. */
export function Tabs({ active, onSelect }: { active: Tab; onSelect?: (tab: Tab) => void }) {
  const prefetch = usePrefetch();
  const warm = (tab: Tab) => prefetch((source) => (tab === "tasks" ? source.listTasks() : source.listExecutions(executionsPage(0))));
  const tabs: { tab: Tab; label: string; href: string }[] = [
    { tab: "executions", label: "Executions", href: "#/" },
    { tab: "tasks", label: "Tasks", href: "#/tasks" },
  ];
  return (
    <nav className="tabs">
      {tabs.map(({ tab, label, href }) => (
        <a
          key={tab}
          href={href}
          className={tab === active ? "active" : undefined}
          aria-current={tab === active ? "page" : undefined}
          onMouseEnter={() => warm(tab)}
          onClick={
            onSelect &&
            ((event) => {
              event.preventDefault();
              onSelect(tab);
            })
          }
        >
          {label}
        </a>
      ))}
    </nav>
  );
}

/** The page a hash routes to. */
function Page({ hash }: { hash: string }) {
  const [path = "", query = ""] = hash.split("?");
  const execution = /^#\/executions\/([^/]+)$/.exec(path);
  if (execution) return <Execution id={decodeURIComponent(execution[1]!)} />;
  const task = /^#\/task\/([^/]+)(\/compare)?$/.exec(path);
  if (task) {
    const name = decodeURIComponent(task[1]!);
    // Keyed, so a new link starts the page afresh rather than keeping the last one's state.
    return task[2] ? <ComparePage key={hash} task={name} query={query} /> : <TaskPage key={name} task={name} query={query} />;
  }
  return path === "#/tasks" ? <Tasks query={query} /> : <Executions query={query} />;
}

/**
 * The viewer. With `projects`, every project in the store may be shown: a selector above the tabs
 * picks one, `projects.current` is shown.
 */
export function App({ projects }: { projects?: { current?: string } } = {}) {
  const hash = useHash();
  const path = hash.split("?")[0]!;
  const tab: Tab = path === "#/tasks" || path.startsWith("#/task/") ? "tasks" : "executions";
  return (
    <>
      <header className="app-bar">
        <div className="app-bar-inner">
          <a href="#/" className="brand">
            <span className="brand-mark" aria-hidden>
              <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
                <path d="M9.5 1 3 9h4.5L6.5 15 13 7H8.5z" />
              </svg>
            </span>
            Thunderjar
          </a>
          <Tabs active={tab} />
          <span className="spacer" />
          {projects && <ProjectSelector current={projects.current} />}
        </div>
      </header>
      <main>
        <Page hash={hash} />
      </main>
    </>
  );
}
