/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

// The comparison page: the groupings ticked on a task's page, side by side. Routed as
// `#/task/<task>/compare?…`, its link holding every grouping's parameters (see groupings.ts), so a
// comparison can be linked and reopened. Commentary is only at the top and the bottom.
import { Fragment, useMemo, useRef, useState } from "react";
import { plural } from "../../../format.ts";
import { abbreviateHash } from "../../../../config/permutations.ts";
import {
  axisTicks,
  byDifference,
  formatItem,
  type Grouping,
  groupingColour,
  letter,
  measurementRow,
  type MeasurementRow,
  median,
  mergesOfQuery,
  parseCompareQuery,
  percentAlong,
  type ResolvedComparison,
  resolveComparison,
  type Scale,
  showValue,
  splitAxes,
  stackRows,
  taskHash,
  varyingTitle,
  withViewSettings,
} from "./groupings.ts";
import { Pending, useLoaded } from "./loaded.tsx";
import { AXIS_LABELS, AxisLabel, betterArrow, DotStrip, GroupingCard, inDisplayOrder, Letter, metricLabel, Pill, rangeOf, TIME_AND_COST, useDismiss } from "./taskParts.tsx";

/** A grouping's hover card, by its index, with `extra` at its foot. */
type CardOf = (index: number, extra?: React.ReactNode) => React.ReactNode;
/** Each grouping's hover card, and what's read out in its place. */
type Tips = { cardOf: CardOf; labels: readonly string[] };
import type { TaskMetric } from "./taskRuns.ts";

/** How many measurements "Top differences" picks, and the comparison shows when its link names none. */
const TOP = 5;

/** The comparison page, loading the task's runs and finding the link's groupings among them. */
export function ComparePage({ task, query }: { task: string; query: string }) {
  const loaded = useLoaded((source) => source.getTaskRuns(task), `taskRuns:${task}`);
  const parsed = useMemo(() => parseCompareQuery(query), [query]);
  return (
    <>
      <p className="crumb">
        <a href={taskHash(task, mergesOfQuery(parsed))}>← {task}</a>
      </p>
      <h1>
        Comparison <span className="h1-sub">· {task}</span>
      </h1>
      <Pending loaded={loaded}>
        {(data) => {
          const resolved = resolveComparison(data.runs, parsed);
          return (
            <>
              <LinkProblems resolved={resolved} />
              <Comparison
                metrics={data.metrics}
                groupings={resolved.groupings}
                measurements={parsed.measurements}
                view={parsed.view}
                onSettings={(measurements, view) => history.replaceState(null, "", `#/task/${encodeURIComponent(task)}/compare?${withViewSettings(query, measurements, view)}`)}
              />
            </>
          );
        }}
      </Pending>
    </>
  );
}

/** The link's items that name no variant, or more than one: listed, never guessed. */
function LinkProblems({ resolved: { ambiguous, unknown } }: { resolved: ResolvedComparison }) {
  if (ambiguous.length === 0 && unknown.length === 0) return null;
  return (
    <div className="warn">
      {ambiguous.map(({ axis, item, matches }) => (
        <p key={`${axis}:${formatItem(item)}`}>
          {AXIS_LABELS[axis]} <code>{formatItem(item)}</code> matches {matches.length} hashes:{" "}
          {matches.map((v) => (
            <code key={v.key}>
              {v.name}@{abbreviateHash(v.hash)}{" "}
            </code>
          ))}
          . Its grouping holds the runs of all of them.
        </p>
      ))}
      {unknown.map(({ axis, item }) => (
        <p key={`${axis}:${formatItem(item)}`}>
          {AXIS_LABELS[axis]} <code>{formatItem(item)}</code> matches no container run of this task.
        </p>
      ))}
    </div>
  );
}

type View = "dots" | "table";

/**
 * Groupings side by side: their parameters, their time and cost, and their measurements. A grouping
 * ticked off fades, and drops out of everything below; its letter and colour stay.
 */
export function Comparison({
  metrics,
  groupings,
  measurements,
  view: initialView = "dots",
  onSettings,
}: {
  metrics: readonly TaskMetric[];
  groupings: readonly Grouping[];
  measurements?: readonly string[];
  view?: View;
  onSettings?: (measurements: string[], view: View) => void;
}) {
  const [off, setOff] = useState<ReadonlySet<number>>(new Set());
  const [view, setViewState] = useState<View>(initialView);
  const on = groupings.map((g, i) => ({ g, i })).filter(({ i }) => !off.has(i));
  const rows = useMemo(() => byDifference(metrics.map((m) => measurementRow(m, on.map(({ g }) => g.runs)))), [metrics, groupings, off]);
  const [chosen, setChosenState] = useState<ReadonlySet<string>>(() => new Set(measurements ?? rows.slice(0, TOP).map((r) => r.metric.key)));
  const setChosen = (next: ReadonlySet<string>) => {
    setChosenState(next);
    onSettings?.([...next], view);
  };
  const setView = (next: View) => {
    setViewState(next);
    onSettings?.([...chosen], next);
  };

  const { varying, same } = splitAxes(groupings);
  const shown = rows.filter((r) => chosen.has(r.metric.key));
  const total = groupings.reduce((n, g) => n + g.runs.length, 0);
  /** Each grouping's hover card, by its index: its letter and the parameters it's compared on, then `extra`. */
  const cardOf: CardOf = (i, extra) => (
    <GroupingCard grouping={groupings[i]!} index={i} axes={inDisplayOrder(varying)}>
      {extra}
    </GroupingCard>
  );
  /** What's read out for each grouping's letter, by its index, in place of its card. */
  const labels = groupings.map((g, i) => varyingTitle(g, inDisplayOrder(varying), `Grouping ${letter(i)}`));
  const tips = { cardOf, labels };
  return (
    <>
      <section className="box">
        <h3>Parameters</h3>
        <p>
          <b>
            {plural(groupings.length, "grouping")}, {plural(total, "container run")}.
          </b>
        </p>
        {same.length > 0 && groupings.length > 0 && (
          <p className="pills">
            <span className="muted">Same in every grouping:</span>
            {inDisplayOrder(same).map((axis) => (
              <Pill key={axis} axis={axis} variants={groupings[0]!.variants[axis]} />
            ))}
          </p>
        )}
        <table className="parameters">
          <thead>
            <tr>
              <th />
              {inDisplayOrder(varying).map((axis) => (
                <th key={axis}>
                  <AxisLabel axis={axis} />
                </th>
              ))}
              <th className="num">Runs</th>
            </tr>
          </thead>
          <tbody>
            {groupings.map((g, i) => (
              <tr key={g.key} className={off.has(i) ? "off" : undefined}>
                <td>
                  <label className="grouping-toggle">
                    <input
                      type="checkbox"
                      checked={!off.has(i)}
                      aria-label={`Include grouping ${letter(i)}`}
                      onChange={() => {
                        const next = new Set(off);
                        if (!next.delete(i)) next.add(i);
                        setOff(next);
                      }}
                    />
                    <Letter index={i} tip={cardOf(i)} label={labels[i]} />
                  </label>
                </td>
                {inDisplayOrder(varying).map((axis) => (
                  <td key={axis} className="pill-cell">
                    <Pill axis={axis} variants={g.variants[axis]} />
                  </td>
                ))}
                <td className="num">{g.runs.length}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {on.length < 2 ? (
        <div className="empty">{groupings.length < 2 ? "Tick at least two groupings on the task page to compare them." : "Tick at least two groupings above to compare them."}</div>
      ) : (
        <>
          <TimeAndCost on={on} tips={tips} />
          <section className="box">
            <h3>Measurements</h3>
            {metrics.length === 0 ? (
              <div className="empty">
                No measurements: none of this task's container runs have been scored. Score them with <code>thunderjar rescore</code>.
              </div>
            ) : (
            <>
            <div className="controls-row">
              <MeasurementsMenu rows={rows} chosen={chosen} onChange={setChosen} />
              <span className="toggle">
                <button type="button" aria-pressed={view === "dots"} onClick={() => setView("dots")}>
                  Dots
                </button>
                <button type="button" aria-pressed={view === "table"} onClick={() => setView("table")}>
                  Table
                </button>
              </span>
            </div>
            {shown.length === 0 ? (
              <p className="muted">No measurements chosen.</p>
            ) : view === "dots" ? (
              shown.map((row) => <DotsRow key={row.metric.key} row={row} letters={on.map(({ i }) => i)} tips={tips} />)
            ) : (
              <MeasurementsTable rows={shown} letters={on.map(({ i }) => i)} tips={tips} />
            )}
            </>
            )}
          </section>
        </>
      )}
    </>
  );
}

/**
 * Each grouping's duration, tokens and cost: a dot per run, its median ticked, on an axis the groupings share.
 * Collapsed at first: the measurements are what a comparison is for.
 */
function TimeAndCost({ on, tips: { cardOf, labels } }: { on: { g: Grouping; i: number }[]; tips: Tips }) {
  const [scales, setScales] = useState<Record<string, Scale>>({});
  return (
    <details className="box collapsible">
      <summary>
        <h3>Time, tokens and cost</h3>
      </summary>
      <div className="three">
        {TIME_AND_COST.map((c) => {
          const all = on.flatMap(({ g }) => g.runs.flatMap((r) => c.of(r) ?? []));
          const [lo, hi] = rangeOf(all);
          const positive = all.filter((v) => v > 0);
          const floor = positive.length ? Math.min(...positive) : undefined;
          const scale = scales[c.key] ?? "linear";
          return (
            <div key={c.key}>
              <div className="strip-head">
                <b className="small">{c.label}</b>
                <span className="toggle small-toggle" role="group" aria-label={`${c.label} scale`}>
                  {(["linear", "log"] as const).map((s) => (
                    <button key={s} type="button" aria-pressed={scale === s} onClick={() => setScales({ ...scales, [c.key]: s })}>
                      {s === "linear" ? "Linear" : "Log"}
                    </button>
                  ))}
                </span>
              </div>
              {on.map(({ g, i }) => {
                const values = g.runs.flatMap((r) => c.of(r) ?? []);
                const middle = median(values);
                return (
                  <div key={g.key} className="strip-row">
                    <Letter index={i} tip={cardOf(i)} label={labels[i]} />
                    {middle === undefined ? (
                      <span className="muted small strip-none">no data</span>
                    ) : (
                      <DotStrip
                        values={values}
                        lo={lo}
                        hi={hi}
                        scale={scale}
                        {...(floor === undefined ? {} : { floor })}
                        colour={groupingColour(i)}
                        className="strip wide"
                        tip={cardOf(
                          i,
                          <>
                            Median {c.label.toLowerCase()}: <b>{c.show(middle)}</b>
                          </>,
                        )}
                        label={`${labels[i]}\nMedian ${c.label.toLowerCase()}: ${c.show(middle)}`}
                      />
                    )}
                    <span className="strip-value">{middle === undefined ? "" : c.show(middle)}</span>
                  </div>
                );
              })}
              <div className="strip-axis">
                <span>{c.show(scale === "log" && floor !== undefined ? Math.max(lo, floor) : lo)}</span>
                <span>{c.show(hi)}</span>
              </div>
            </div>
          );
        })}
      </div>
    </details>
  );
}

/** A measurement's name, its direction, and how many of the runs have it, if not all. */
function MeasurementName({ row }: { row: MeasurementRow }) {
  const covered = row.covered.reduce((a, b) => a + b, 0);
  const runs = row.runs.reduce((a, b) => a + b, 0);
  return (
    <>
      {metricLabel(row.metric)} <span className="muted">{betterArrow(row.metric)}</span>
      {covered < runs && <span className="coverage">{`${covered} of ${runs} runs`}</span>}
    </>
  );
}

/** How far apart, in percent of the track, two letters must be to share a row. */
const LETTER_GAP = 4;
/** How far down each row of stacked letters is, in pixels. */
const ROW_HEIGHT = 24;

/** One measurement: each grouping's letter on the measurement's own axis, stacked where they'd overlap, and the best. */
function DotsRow({ row, letters, tips: { cardOf, labels } }: { row: MeasurementRow; letters: number[]; tips: Tips }) {
  const positions = row.values.map((v) => (v === undefined ? undefined : percentAlong(v, row.lo, row.hi)));
  const stacked = stackRows(positions, LETTER_GAP);
  const rowsUsed = Math.max(0, ...stacked.filter((_, i) => positions[i] !== undefined)) + 1;
  const axisTop = rowsUsed * ROW_HEIGHT + 4;
  const noData = row.values.flatMap((v, i) => (v === undefined ? [letter(letters[i]!)] : []));
  return (
    <div className="measurement-row">
      <span className="measurement-name">
        <MeasurementName row={row} />
      </span>
      <div className="track" style={{ height: axisTop + 20, "--axis-top": `${axisTop}px` } as React.CSSProperties}>
        {axisTicks(row.kind, row.lo, row.hi).map((tick) => (
          <Fragment key={tick}>
            <span className="tick" style={{ left: `${percentAlong(tick, row.lo, row.hi)}%` }} />
            <span className="tick-label" style={{ left: `${percentAlong(tick, row.lo, row.hi)}%` }}>
              {showValue(row.kind, tick)}
            </span>
          </Fragment>
        ))}
        {row.values.map((v, i) =>
          v === undefined ? null : (
            <Letter
              key={letters[i]}
              index={letters[i]!}
              hollow={row.covered[i]! < row.runs[i]!}
              tip={cardOf(
                letters[i]!,
                <>
                  {metricLabel(row.metric)}: <b>{showValue(row.kind, v)}</b>
                  <span className="muted"> from {`${row.covered[i]} of ${row.runs[i]}`} runs</span>
                </>,
              )}
              label={`${labels[letters[i]!]}\n${metricLabel(row.metric)}: ${showValue(row.kind, v)}, from ${row.covered[i]} of ${row.runs[i]} runs`}
              style={{ position: "absolute", left: `${positions[i]}%`, top: stacked[i]! * ROW_HEIGHT, marginLeft: -11 }}
            />
          ),
        )}
      </div>
      <span className="measurement-best">
        {row.best !== undefined && (
          <span className="best-of">
            <Letter index={letters[row.best]!} tip={cardOf(letters[row.best]!)} label={labels[letters[row.best]!]} /> best
          </span>
        )}
        {noData.length > 0 && <span className="muted no-data">{noData.join(", ")}: no data</span>}
      </span>
    </div>
  );
}

/** The measurements as a table: a column per grouping, its best value bold. */
function MeasurementsTable({ rows, letters, tips: { cardOf, labels } }: { rows: MeasurementRow[]; letters: number[]; tips: Tips }) {
  return (
    <div className="scroll">
      <table className="measurements">
        <thead>
          <tr>
            <th />
            {letters.map((i) => (
              <th key={i} className="num">
                <Letter index={i} tip={cardOf(i)} label={labels[i]} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.metric.key}>
              <td>
                <MeasurementName row={row} />
              </td>
              {row.values.map((v, i) =>
                v === undefined ? (
                  <td key={letters[i]} className="num muted" title="None of this grouping's runs have this measurement">
                    no data
                  </td>
                ) : (
                  <td key={letters[i]} className={`num${row.best === i ? " best" : ""}`}>
                    {showValue(row.kind, v)}
                    {row.covered[i]! < row.runs[i]! && <span className="detail">{`${row.covered[i]} of ${row.runs[i]} runs`}</span>}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The Measurements dropdown: a filter, All, None and Top differences, and a checkbox each, biggest difference first. */
export function MeasurementsMenu({ rows, chosen, onChange }: { rows: readonly MeasurementRow[]; chosen: ReadonlySet<string>; onChange: (chosen: ReadonlySet<string>) => void }) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, open, () => setOpen(false));
  const q = filter.toLowerCase();
  const matching = rows.filter((r) => metricLabel(r.metric).toLowerCase().includes(q));
  const flip = (key: string) => {
    const next = new Set(chosen);
    if (!next.delete(key)) next.add(key);
    onChange(next);
  };
  const count = rows.filter((r) => chosen.has(r.metric.key)).length;
  return (
    <div className="dropdown" ref={ref}>
      <button type="button" className="dropdown-button" aria-expanded={open} onClick={() => setOpen(!open)}>
        Measurements <b>{count}</b> of {rows.length} ▾
      </button>
      {open && (
        <div className="dropdown-menu">
          <input type="search" placeholder={`Filter ${rows.length} measurements`} value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter measurements" autoFocus />
          <div className="dropdown-actions">
            <button type="button" onClick={() => onChange(new Set(rows.map((r) => r.metric.key)))}>
              All
            </button>
            <button type="button" onClick={() => onChange(new Set())}>
              None
            </button>
            <button type="button" onClick={() => onChange(new Set(rows.slice(0, TOP).map((r) => r.metric.key)))}>
              Top {TOP} differences
            </button>
          </div>
          <p className="dropdown-heading">Biggest difference first</p>
          {matching.map((r) => (
            <label key={r.metric.key}>
              <input type="checkbox" checked={chosen.has(r.metric.key)} onChange={() => flip(r.metric.key)} />
              <span className="grow">
                <MeasurementName row={r} />
              </span>
            </label>
          ))}
          {matching.length === 0 && <p className="muted small">No match</p>}
        </div>
      )}
    </div>
  );
}
