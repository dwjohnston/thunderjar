/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

// A task's page: every container run of the task, whichever execution it came from, pooled into
// groupings of runs whose five parameters are the same, after any variants treated as the same.
// Ticked groupings open the comparison page. Routed as `#/task/<task>?same=…`.
import { Fragment, useMemo, useRef, useState } from "react";
import { AXES, abbreviateHash, type Axis } from "../../../../config/permutations.ts";
import { dollars, duration, plural } from "../../../format.ts";
import {
  addMerge,
  compareHash,
  defaultColumns,
  type Grouping,
  groupingsOf,
  groupingValue,
  kindOf,
  median,
  type Merge,
  mergesAsItems,
  mergesFromItems,
  parseTaskQuery,
  pillText,
  showValue,
  splitAxes,
  taskHash,
  filterRuns,
  filtersFromItems,
  mergesAfterFilter,
  parseTaskFilters,
  setFilter,
  type Filter,
  axisSortKey,
  compareSortValues,
  parseTaskSort,
  type Sort,
  extraModelId,
  variantOf,
  variantsOf,
} from "./groupings.ts";
import { Pending, useLoaded } from "./loaded.tsx";
import { localMinute } from "./localTime.ts";
import { AXIS_LABELS, AxisLabel, axisStyle, betterArrow, CogIcon, FunnelIcon, SortIcon, DotStrip, inDisplayOrder, metricLabel, Pill, rangeOf, TIME_AND_COST, useDismiss } from "./taskParts.tsx";
import type { TaskMetric, TaskRun, TaskRuns } from "./taskRuns.ts";

/** A run's short name: the end of its execution's ID, and its place in it. */
/** Whether every one of `keys` is ticked. */
export const allTicked = (ticked: ReadonlySet<string>, keys: readonly string[]) => keys.length > 0 && keys.every((k) => ticked.has(k));

/** `ticked` with every one of `keys` ticked, or, if they all are already, none of them. Others stay as they are. */
export function toggleSome(ticked: ReadonlySet<string>, keys: readonly string[]): ReadonlySet<string> {
  const next = new Set(ticked);
  const all = keys.every((k) => next.has(k));
  for (const k of keys) {
    if (all) next.delete(k);
    else next.add(k);
  }
  return next;
}

/** A value's name heading in a popover: clicking it ticks all its hashes, or unticks them if all are ticked. */
function NameToggle({ name, keys, ticked, onChange }: { name: string; keys: readonly string[]; ticked: ReadonlySet<string>; onChange: (next: ReadonlySet<string>) => void }) {
  const all = keys.every((k) => ticked.has(k));
  const label = `${all ? "Untick" : "Tick"} ${name}${keys.length > 1 ? `, all ${keys.length} hashes` : ""}`;
  return (
    <button type="button" className="name-toggle" aria-label={label} title={label} onClick={() => onChange(toggleSome(ticked, keys))}>
      {name}
    </button>
  );
}

/** Ticks every one of `keys`, or none if they're all ticked already. */
export const toggleAll = (ticked: ReadonlySet<string>, keys: readonly string[]): ReadonlySet<string> =>
  allTicked(ticked, keys) ? new Set() : new Set(keys);

/** A container run's full name: its execution's ID and its `<permutation>-<iteration>`. */
export const runName = (run: TaskRun) => `${run.executionId} ${run.name}`;

/** When a container run ran, to the minute, in `timeZone`, the reader's by default, e.g. `2026-12-01 20:15+11:00`. */
export const ranAtLabel = (ranAt: string, timeZone?: string) => localMinute(ranAt, timeZone);

/** The task page, loading the task's runs. Its merges are kept in the URL, replaced rather than pushed. */
export function TaskPage({ task, query }: { task: string; query: string }) {
  const loaded = useLoaded((source) => source.getTaskRuns(task), `taskRuns:${task}`);
  return (
    <>
      <p className="crumb">
        <a href="#/tasks">← Tasks</a>
      </p>
      <h1>{task}</h1>
      <Pending loaded={loaded}>
        {(data) => <Groupings data={data} query={query} onMerges={(hash) => history.replaceState(null, "", hash)} />}
      </Pending>
    </>
  );
}


/** The groupings of `data`'s runs, after the merges and sort in `query`. `onMerges` is given the page's new hash when either changes. */
export function Groupings({ data, query = "", onMerges }: { data: TaskRuns; query?: string; onMerges?: (hash: string) => void }) {
  const { task, runs, metrics } = data;
  const [merges, setMergesState] = useState<Merge[]>(() => mergesFromItems(runs, parseTaskQuery(query)));
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [columns, setColumns] = useState<ReadonlySet<string>>(() => new Set(defaultColumns(metrics)));
  const [sort, setSort] = useState<Sort>(() => parseTaskSort(query));
  const [filters, setFiltersState] = useState<Filter[]>(() => filtersFromItems(runs, parseTaskFilters(query)));
  const [popover, setPopover] = useState<{ kind: "pool" | "filter"; axis: Axis; top: number; left: number } | undefined>();
  const [detail, setDetail] = useState<TaskRun | undefined>();

  const link = (m: readonly Merge[], s: Sort, f: readonly Filter[]) => onMerges?.(taskHash(task, mergesAsItems(runs, m), s, mergesAsItems(runs, f)));
  const setMerges = (next: Merge[]) => {
    setMergesState(next);
    setTicked(new Set());
    link(next, sort, filters);
  };
  /** Filters out `keys` of `axis`, unsetting its pools if any of them is pooled. */
  const setFilters = (axis: Axis, keys: readonly string[]) => {
    const nextFilters = setFilter(filters, axis, keys);
    const nextMerges = mergesAfterFilter(merges, axis, keys);
    setFiltersState(nextFilters);
    setMergesState(nextMerges);
    setTicked(new Set());
    link(nextMerges, sort, nextFilters);
  };
  const visible = useMemo(() => filterRuns(runs, filters), [runs, filters]);
  const groupings = useMemo(() => groupingsOf(visible, merges), [visible, merges]);
  if (runs.length === 0) return <p className="muted">No container runs of this task recorded.</p>;
  // The filter popover stays open, so a value can be ticked again straight away.
  const filterPopover = popover?.kind === "filter" && (
    <FilterPopover
      axis={popover.axis}
      runs={runs}
      hidden={filters.find((f) => f.axis === popover.axis)?.keys ?? []}
      style={{ top: popover.top, left: popover.left }}
      onChange={(keys) => setFilters(popover.axis, keys)}
      onClose={() => setPopover(undefined)}
    />
  );
  if (visible.length === 0) {
    return (
      <>
        <div className="empty">
          The filters leave out every container run.{" "}
          <button type="button" className="link" onClick={() => (setFiltersState([]), link(merges, sort, []))}>
            Clear the filters
          </button>
        </div>
        {filterPopover}
      </>
    );
  }

  const { varying, same } = splitAxes(groupings);
  const shownMetrics = metrics.filter((m) => columns.has(m.key));
  const shownTimes = TIME_AND_COST.filter((c) => columns.has(c.key));
  const sorted = sortGroupings(groupings, sort, metrics);
  const chosen = sorted.filter((g) => ticked.has(g.key));
  const toggle = (set: ReadonlySet<string>, key: string) => {
    const next = new Set(set);
    if (!next.delete(key)) next.add(key);
    return next;
  };
  const openPopover = (axis: Axis, anchor: HTMLElement, kind: "pool" | "filter" = "pool") => {
    if (popover?.axis === axis && popover.kind === kind) return setPopover(undefined);
    const r = anchor.getBoundingClientRect();
    setPopover({ kind, axis, top: r.bottom + scrollY + 6, left: Math.max(8, Math.min(r.left + scrollX, scrollX + innerWidth - 416)) });
  };
  /** Sorts by `key`, or flips it if already sorted by it. A parameter starts A to Z, a number largest first. */
  const sortBy = (key: string, first: 1 | -1 = -1) => {
    const next: Sort = sort.key === key ? { key, dir: sort.dir === 1 ? -1 : 1 } : { key, dir: first };
    setSort(next);
    link(merges, next, filters);
  };
  /** The sort button of a column: ⇅ until it's sorted by, then which way. */
  const sortButton = (key: string, label: string, first: 1 | -1 = -1) => {
    const on = sort.key === key;
    const title = on ? `Sorted by ${label}, ${sort.dir > 0 ? "ascending" : "descending"}. Click to reverse.` : `Sort by ${label}`;
    return (
      <button type="button" className={`icon-button${on ? " on" : ""}`} aria-label={title} title={title} onClick={() => sortBy(key, first)}>
        <SortIcon dir={on ? sort.dir : undefined} />
      </button>
    );
  };
  const header = (key: string, label: string, className?: string, title?: string) => (
    <th className={className} title={title}>
      <span className="column-head">
        {label}
        {sortButton(key, label)}
      </span>
    </th>
  );
  const filtered = (axis: Axis) => filters.some((f) => f.axis === axis);
  const filterButton = (axis: Axis) => (
    <button
      type="button"
      className={`icon-button${filtered(axis) ? " on" : ""}`}
      data-anchor
      aria-label={`Filter ${AXIS_LABELS[axis]}`}
      title={filtered(axis) ? `Filter ${AXIS_LABELS[axis]}: some values left out` : `Filter ${AXIS_LABELS[axis]}`}
      aria-expanded={popover?.axis === axis && popover.kind === "filter"}
      onClick={(e) => openPopover(axis, e.currentTarget, "filter")}
    >
      <FunnelIcon />
    </button>
  );
  const ranges = Object.fromEntries(TIME_AND_COST.map((c) => [c.key, rangeOf(visible.flatMap((r) => c.of(r) ?? []))]));

  return (
    <>
      <MergeChips runs={visible} merges={merges} onUndo={(i) => setMerges(merges.filter((_, j) => j !== i))} />
      <div className="controls-row">
        {same.length ? (
          <>
            <span className="muted">Same in every grouping:</span>
            {inDisplayOrder(same).map((axis) => (
              <span key={axis} className="same-axis">
              <button
                type="button"
                className="pill-button"
                data-anchor
                aria-expanded={popover?.axis === axis && popover.kind === "pool"}
                aria-label={`Pool ${AXIS_LABELS[axis]}`}
                title={`Pool ${AXIS_LABELS[axis]}`}
                onClick={(e) => openPopover(axis, e.currentTarget)}
              >
                <Pill axis={axis} variants={groupings[0]!.variants[axis]} />
              </button>
              </span>
            ))}
          </>
        ) : (
          <span className="muted">Every parameter varies.</span>
        )}
        <span className="spacer" />
        <ColumnsMenu metrics={metrics} columns={columns} onChange={setColumns} />
      </div>
      <div className="scroll card">
        <table className="groupings">
          <thead>
            <tr>
              <th>
                <span className="row-controls">
                  <span className="expand" aria-hidden />
                  <input
                    type="checkbox"
                    aria-label="Tick every grouping"
                    checked={allTicked(ticked, sorted.map((g) => g.key))}
                    ref={(box) => {
                      if (box) box.indeterminate = ticked.size > 0 && !allTicked(ticked, sorted.map((g) => g.key));
                    }}
                    onChange={() => setTicked(toggleAll(ticked, sorted.map((g) => g.key)))}
                  />
                </span>
              </th>
              {inDisplayOrder(varying).map((axis) => (
                <th key={axis}>
                  <span className="column-head axis-header" style={axisStyle(axis)}>
                    {AXIS_LABELS[axis]}
                    <button
                      type="button"
                      className="icon-button"
                      data-anchor
                      aria-label={`Pool ${AXIS_LABELS[axis]}`}
                      title={`Pool ${AXIS_LABELS[axis]}: treat some of its values as the same`}
                      aria-expanded={popover?.axis === axis && popover.kind === "pool"}
                      onClick={(e) => openPopover(axis, e.currentTarget)}
                    >
                      <CogIcon />
                    </button>
                    {filterButton(axis)}
                    {sortButton(axis, AXIS_LABELS[axis], 1)}
                  </span>
                </th>
              ))}
              {header("runs", "Runs", "num")}
              {shownTimes.map((c) => header(c.key, c.label, undefined))}
              {shownMetrics.map((m) => header(m.key, metricLabel(m), "num", m.better && `${m.better === "higher" ? "Higher" : "Lower"} is better`))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((g) => (
              <Fragment key={g.key}>
                <tr className={ticked.has(g.key) ? "ticked" : undefined}>
                  <td>
                    <span className="row-controls">
                      <button type="button" className="expand" aria-expanded={open.has(g.key)} aria-label="Show container runs" onClick={() => setOpen(toggle(open, g.key))}>
                        {open.has(g.key) ? "▾" : "▸"}
                      </button>
                      <input type="checkbox" checked={ticked.has(g.key)} aria-label="Tick grouping" onChange={() => setTicked(toggle(ticked, g.key))} />
                    </span>
                  </td>
                  {inDisplayOrder(varying).map((axis) => (
                    <td key={axis} className="pill-cell">
                      <Pill axis={axis} variants={g.variants[axis]} />
                    </td>
                  ))}
                  <td className="num" title={`From ${plural(new Set(g.runs.map((r) => r.executionId)).size, "execution")}`}>
                    {g.runs.length}
                  </td>
                  {shownTimes.map((c) => {
                    const values = g.runs.flatMap((r) => c.of(r) ?? []);
                    const [lo, hi] = ranges[c.key]!;
                    const middle = median(values);
                    return (
                      <td key={c.key}>
                        {middle === undefined ? (
                          <span className="muted">—</span>
                        ) : (
                          <span className="spread">
                            <DotStrip values={values} lo={lo} hi={hi} />
                            <span>{c.show(middle)}</span>
                          </span>
                        )}
                      </td>
                    );
                  })}
                  {shownMetrics.map((m) => (
                    <MetricCell key={m.key} metric={m} runs={g.runs} />
                  ))}
                </tr>
                {open.has(g.key) && <RunRows grouping={g} times={shownTimes} metrics={shownMetrics} span={1 + varying.length} onDetail={setDetail} />}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <div className="compare-bar">
        <span>{plural(chosen.length, "grouping")} ticked</span>
        <a className={`button primary${chosen.length < 2 ? " disabled" : ""}`} aria-disabled={chosen.length < 2} href={chosen.length < 2 ? undefined : compareHash(task, chosen)}>
          Compare {chosen.length >= 2 ? `${chosen.length} ` : ""}→
        </a>
      </div>
      {filterPopover}
      {popover?.kind === "pool" && (
        <VariantsPopover
          axis={popover.axis}
          runs={visible}
          merges={merges}
          style={{ top: popover.top, left: popover.left }}
          onMerges={setMerges}
          onClose={() => setPopover(undefined)}
        />
      )}
      {detail && <RunDetail run={detail} onClose={() => setDetail(undefined)} />}
    </>
  );
}

/** `groupings` sorted by `sort`: by a parameter's names then hashes, runs, a time or cost's median, or a metric's value. Ties go to the one with more runs. */
function sortGroupings(groupings: readonly Grouping[], sort: Sort, metrics: readonly TaskMetric[]): Grouping[] {
  const valueOf = (g: Grouping): number | string => {
    if ((AXES as readonly string[]).includes(sort.key)) return axisSortKey(g, sort.key as Axis);
    if (sort.key === "runs") return g.runs.length;
    const time = TIME_AND_COST.find((c) => c.key === sort.key);
    if (time) return median(g.runs.flatMap((r) => time.of(r) ?? [])) ?? Number.NEGATIVE_INFINITY;
    const metric = metrics.find((m) => m.key === sort.key);
    return metric === undefined ? 0 : (groupingValue(metric, g.runs).value ?? Number.NEGATIVE_INFINITY);
  };
  return groupings.toSorted((a, b) => compareSortValues(valueOf(a), valueOf(b)) * sort.dir || b.runs.length - a.runs.length);
}

/** A grouping's value of a metric: a bar and percentage for a rate, else the number, and how many of its runs have it if not all. */
function MetricCell({ metric, runs }: { metric: TaskMetric; runs: readonly TaskRun[] }) {
  const { value, covered } = groupingValue(metric, runs);
  const kind = kindOf(metric.stat);
  if (value === undefined) {
    return (
      <td className="num muted" title="None of its runs have this measurement">
        no data
      </td>
    );
  }
  return (
    <td className="num" title={covered < runs.length ? `From the ${covered} of ${runs.length} runs that have it` : undefined}>
      {kind === "rate" && (
        <span className="bar">
          <i style={{ width: `${value * 100}%` }} />
        </span>
      )}
      {showValue(kind, value)}
      {covered < runs.length && <span className="detail">{`${covered} of ${runs.length} runs`}</span>}
    </td>
  );
}

/** A grouping's container runs, beneath its row. */
function RunRows({ grouping, times, metrics, span, onDetail }: { grouping: Grouping; times: typeof TIME_AND_COST; metrics: TaskMetric[]; span: number; onDetail: (run: TaskRun) => void }) {
  const mixed = inDisplayOrder(Object.keys(grouping.variants) as Axis[]).filter((axis) => grouping.variants[axis].length > 1);
  const runs = grouping.runs.toSorted((a, b) => a.executionId.localeCompare(b.executionId) || a.name.localeCompare(b.name, undefined, { numeric: true }));
  return (
    <>
      {runs.map((run, i) => (
        <Fragment key={run.containerRunId}>
          {/* Its own row, across every column, so its full ID doesn't widen the caret column. */}
          <tr className="run-row run-head-row">
            <td colSpan={span + 1 + times.length + metrics.length}>
              <span className="run-head">
                <button type="button" className="small-button" aria-label={`Details of container run ${run.name}`} onClick={() => onDetail(run)}>
                  Details
                </button>
                <time className="run-time" dateTime={run.ranAt}>
                  {ranAtLabel(run.ranAt)}
                </time>
                <code className="run-id" title={run.containerRunId}>
                  {runName(run)}
                </code>
              </span>
              {mixed.map((axis) => {
                const v = variantOf(run, axis);
                return (
                  <span key={axis} className="raw-hash" style={axisStyle(axis)} title={`${AXIS_LABELS[axis]}: ${v.name} @ ${v.hash}`}>
                    {AXIS_LABELS[axis]} <code>{abbreviateHash(v.hash)}</code>
                  </span>
                );
              })}
            </td>
          </tr>
          <tr className={`run-row${i === runs.length - 1 ? " last" : ""}`}>
            <td colSpan={span} />
          <td className="num">
            <span className={run.clean ? "status-complete" : "status-failed"}>{run.end}</span>
          </td>
          {times.map((c) => {
            const value = c.of(run);
            return <td key={c.key}>{value === undefined ? <span className="muted">—</span> : c.show(value)}</td>;
          })}
          {metrics.map((m) => {
            const value = run.values[m.key];
            if (value === undefined) return <td key={m.key} className="num muted" title="This run doesn't have this measurement">—</td>;
            return (
              <td key={m.key} className="num">
                {kindOf(m.stat) === "rate" ? (value ? "yes" : "no") : showValue("number", value)}
              </td>
            );
          })}
          </tr>
        </Fragment>
      ))}
    </>
  );
}

/** The merges in force, each with an Undo. */
function MergeChips({ runs, merges, onUndo }: { runs: readonly TaskRun[]; merges: readonly Merge[]; onUndo: (index: number) => void }) {
  return (
    <div className="controls-row">
      {merges.length === 0 ? (
        <span className="muted small">No parameters treated as the same.</span>
      ) : (
        <>
          <span className="muted small">Treated as the same:</span>
          {merges.map((merge, i) => {
            const variants = variantsOf(runs, merge.axis).filter((v) => merge.keys.includes(v.key));
            return (
              <span key={merge.keys.join(",")} className="chip">
                <AxisLabel axis={merge.axis} /> {pillText(variants).name} <span className="muted">({merge.keys.length})</span>
                <button type="button" onClick={() => onUndo(i)}>
                  Undo
                </button>
              </span>
            );
          })}
        </>
      )}
    </div>
  );
}

/** The Columns dropdown: time and cost, off by default, and the task's measurements. */
export function ColumnsMenu({ metrics, columns, onChange }: { metrics: readonly TaskMetric[]; columns: ReadonlySet<string>; onChange: (columns: ReadonlySet<string>) => void }) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, open, () => setOpen(false));
  const q = filter.toLowerCase();
  const times = TIME_AND_COST.filter((c) => c.label.toLowerCase().includes(q));
  const measured = metrics.filter((m) => metricLabel(m).toLowerCase().includes(q));
  const flip = (key: string) => {
    const next = new Set(columns);
    if (!next.delete(key)) next.add(key);
    onChange(next);
  };
  const count = [...columns].filter((key) => TIME_AND_COST.some((c) => c.key === key) || metrics.some((m) => m.key === key)).length;
  return (
    <div className="dropdown" ref={ref}>
      <button type="button" className="dropdown-button" aria-expanded={open} onClick={() => setOpen(!open)}>
        Columns <b>{count}</b> ▾
      </button>
      {open && (
        <div className="dropdown-menu right">
          <input type="search" placeholder={`Filter ${TIME_AND_COST.length + metrics.length} columns`} value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter columns" autoFocus />
          {times.length > 0 && <p className="dropdown-heading">Time and cost</p>}
          {times.map((c) => (
            <label key={c.key}>
              <input type="checkbox" checked={columns.has(c.key)} onChange={() => flip(c.key)} /> {c.label}
            </label>
          ))}
          {measured.length > 0 && <p className="dropdown-heading">Measurements</p>}
          {measured.map((m) => (
            <label key={m.key}>
              <input type="checkbox" checked={columns.has(m.key)} onChange={() => flip(m.key)} /> {metricLabel(m)} <span className="muted">{betterArrow(m)}</span>
            </label>
          ))}
          {times.length + measured.length === 0 && <p className="muted small">No match</p>}
        </div>
      )}
    </div>
  );
}

/** One parameter's raw values, never pooled, each with a checkbox: unticking one leaves out its container runs. */
export function FilterPopover({
  axis,
  runs,
  hidden,
  style,
  onChange,
  onClose,
}: {
  axis: Axis;
  runs: readonly TaskRun[];
  hidden: readonly string[];
  style?: React.CSSProperties;
  onChange: (hidden: string[]) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, true, onClose);
  const variants = variantsOf(runs, axis);
  const keys = variants.map((v) => v.key);
  const shown = new Set(keys.filter((k) => !hidden.includes(k)));
  const show = (next: ReadonlySet<string>) => onChange(keys.filter((k) => !next.has(k)));
  return (
    <div className="popover" role="dialog" aria-label={`Filter ${AXIS_LABELS[axis]}`} style={{ ...axisStyle(axis), ...style }} ref={ref}>
      <div className="popover-head">
        <AxisLabel axis={axis} />
        <span className="popover-actions">
          <button type="button" className="link" onClick={() => show(toggleAll(shown, keys))}>
            {allTicked(shown, keys) ? "Unselect all" : "Select all"}
          </button>
          <button type="button" className="small-button" onClick={onClose}>
            Close
          </button>
        </span>
      </div>
      <div className="popover-list">
      {[...new Set(variants.map((v) => v.name))].map((name) => (
        <div key={name} className="variant-name">
          <NameToggle name={name} keys={variants.filter((v) => v.name === name).map((v) => v.key)} ticked={shown} onChange={show} />
          {variants
            .filter((v) => v.name === name)
            .map((v) => (
              <label key={v.key} className="variant">
                <input
                  type="checkbox"
                  checked={shown.has(v.key)}
                  onChange={() => {
                    const next = new Set(shown);
                    if (!next.delete(v.key)) next.add(v.key);
                    show(next);
                  }}
                  aria-label={`${name} ${abbreviateHash(v.hash)}`}
                />
                <code className="hash-tag">{abbreviateHash(v.hash)}</code>
                <span className="muted">
                  {plural(v.runs, "run")}
                  {v.modelId !== undefined && extraModelId(name, v.modelId) !== undefined && ` · ${v.modelId}`}
                </span>
              </label>
            ))}
        </div>
      ))}
      </div>
      <div className="popover-foot">
        <span className="muted small">{hidden.length ? `${plural(hidden.length, "value")} left out` : "All shown"}</span>
      </div>
    </div>
  );
}

/** One parameter's variants, by name, each hash with its runs, to treat some as the same, or undo a merge. */
export function VariantsPopover({
  axis,
  runs,
  merges,
  style,
  onMerges,
  onClose,
}: {
  axis: Axis;
  runs: readonly TaskRun[];
  merges: readonly Merge[];
  style?: React.CSSProperties;
  onMerges: (merges: Merge[]) => void;
  onClose: () => void;
}) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, true, onClose);
  const variants = variantsOf(runs, axis);
  const names = [...new Set(variants.map((v) => v.name))];
  const mine = merges.map((merge, i) => ({ merge, i })).filter(({ merge }) => merge.axis === axis);
  const tagOf = (key: string) => {
    const at = mine.findIndex(({ merge }) => merge.keys.includes(key));
    return at === -1 ? undefined : at + 1;
  };
  const merge = (keys: string[]) => {
    onMerges(addMerge(merges, axis, keys));
    setPicked(new Set());
  };
  return (
    <div className="popover" role="dialog" aria-label={`${AXIS_LABELS[axis]} variants`} style={{ ...axisStyle(axis), ...style }} ref={ref}>
      <div className="popover-head">
        <AxisLabel axis={axis} />
        <span className="popover-actions">
          <button type="button" className="link" onClick={() => setPicked(toggleAll(picked, variants.map((v) => v.key)))}>
            {allTicked(picked, variants.map((v) => v.key)) ? "Unselect all" : "Select all"}
          </button>
          <button type="button" className="small-button" onClick={onClose}>
            Close
          </button>
        </span>
      </div>
      <div className="popover-list">
      {names.map((name) => {
        const hashes = variants.filter((v) => v.name === name);
        const unmerged = new Set(hashes.map((v) => tagOf(v.key) ?? v.key)).size > 1;
        return (
          <div key={name} className="variant-name">
            <NameToggle name={name} keys={hashes.map((v) => v.key)} ticked={picked} onChange={setPicked} />
            {hashes.map((v) => {
              const tag = tagOf(v.key);
              return (
                <label key={v.key} className="variant">
                  <input
                    type="checkbox"
                    checked={picked.has(v.key)}
                    onChange={() => {
                      const next = new Set(picked);
                      if (!next.delete(v.key)) next.add(v.key);
                      setPicked(next);
                    }}
                    aria-label={`${name} ${abbreviateHash(v.hash)}`}
                  />
                  <code className="hash-tag">{abbreviateHash(v.hash)}</code>
                  <span className="muted">
                    {plural(v.runs, "run")}
                    {v.modelId !== undefined && extraModelId(name, v.modelId) !== undefined && ` · ${v.modelId}`}
                    {tag !== undefined && (
                      <span className="merge-tag" title={`Treated as the same as the others marked ≈${tag}`}>
                        ≈{tag}
                      </span>
                    )}
                  </span>
                </label>
              );
            })}
            {hashes.length > 1 && unmerged && (
              <button type="button" className="link merge-these" onClick={() => merge(hashes.map((v) => v.key))}>
                Treat these {hashes.length} hashes as the same
              </button>
            )}
          </div>
        );
      })}
      </div>
      {mine.length > 0 && (
        <div className="popover-merges">
          {mine.map(({ merge: m, i }, at) => (
            <span key={m.keys.join(",")} className="chip">
              ≈{at + 1} {pillText(variants.filter((v) => m.keys.includes(v.key))).name} <span className="muted">({m.keys.length})</span>
              <button type="button" onClick={() => onMerges(merges.filter((_, j) => j !== i))}>
                Undo
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="popover-foot">
        <button type="button" disabled={picked.size < 2} onClick={() => merge([...picked])}>
          Treat {picked.size >= 2 ? `${picked.size} ` : ""}ticked as the same
        </button>
      </div>
    </div>
  );
}

/** A container run's details: its full ID, its five parameters as recorded, its time and cost, and its final reply. */
export function RunDetail({ run, onClose }: { run: TaskRun; onClose: () => void }) {
  const [copied, setCopied] = useState<string | undefined>();
  // Read only now: a task's replies together can be MBs.
  const loaded = useLoaded((source) => source.getReply(run.executionId, run.containerRunId), `reply:${run.containerRunId}`);
  const reply = loaded.state === "loaded" ? loaded.data.reply : undefined;
  const ref = useRef<HTMLElement>(null);
  useDismiss(ref, true, onClose);
  const copy = (text: string, what: string) =>
    navigator.clipboard?.writeText(text).then(
      () => setCopied(what),
      () => setCopied("failed"),
    );
  return (
    <>
      <div className="scrim" />
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={`Container run ${run.name}`} ref={ref}>
        <div className="drawer-head">
          <div>
            <p className="muted small">Container run</p>
            <h2>{runName(run)}</h2>
            <p className="run-full-id">
              <code>{run.containerRunId}</code>
              <button type="button" className="small-button" onClick={() => copy(run.containerRunId, "id")} aria-label="Copy container run ID">
                {copied === "id" ? "Copied" : "Copy ID"}
              </button>
            </p>
          </div>
          <button type="button" onClick={onClose} autoFocus>
            Close
          </button>
        </div>
        <p>
          <span className={run.clean ? "status-complete" : "status-failed"}>{run.end}</span>
          <span className="muted">
            {" · "}
            {duration(run.durationMs)}
            {run.tokens !== undefined && ` · ${run.tokens.toLocaleString("en-US")} tokens`}
            {run.costUsd !== undefined && ` · ${dollars(run.costUsd)}`}
            {" · "}
            <time dateTime={run.ranAt}>{ranAtLabel(run.ranAt)}</time>
          </span>
        </p>
        <p className="pills">
          {inDisplayOrder(Object.keys(run.parameters) as Axis[]).map((axis) => (
            <Pill key={axis} axis={axis} variants={[variantOf(run, axis)]} />
          ))}
        </p>
        <div className="drawer-head">
          <h3>Final reply</h3>
          {reply?.outcome === "collected" && (
            <button type="button" className="small-button" onClick={() => copy(reply.text, "reply")}>
              {copied === "reply" ? "Copied" : "Copy"}
            </button>
          )}
        </div>
        <Pending loaded={loaded}>
          {() =>
            reply === undefined ? (
              <p className="muted">Not recorded: the run predates final replies.</p>
            ) : reply.outcome === "unavailable" ? (
              <p className="muted">Not collected: {reply.reason}</p>
            ) : (
              <div className="reply">{reply.text}</div>
            )
          }
        </Pending>
      </aside>
    </>
  );
}
