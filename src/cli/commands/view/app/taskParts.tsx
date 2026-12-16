/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

// Pieces the groupings page and the comparison page share: a parameter's pill, a grouping's
// letter, and a strip of one dot per container run.
import { Fragment, type ReactNode, useEffect } from "react";
import type { Axis } from "../../../../config/permutations.ts";
import { dollars, duration, thousands } from "../../../format.ts";
import type { TaskMetric, TaskRun } from "./taskRuns.ts";
import { AXIS_LABELS, type Grouping, groupingColour, letter, median, percentOn, pillText, type Scale, type Variant } from "./groupings.ts";
import { useHoverCard } from "./hoverCard.tsx";
import { localMinute } from "./localTime.ts";

/** The axes in the order the pages show them, each with its label and colour. */
export const DISPLAY_AXES: Axis[] = ["baseImage", "codeState", "promptSet", "initialPrompt", "harnessModel"];

export { AXIS_LABELS };

/** The CSS of `axis`'s colour, for its pills and labels. */
export const axisStyle = (axis: Axis) => ({ "--c": `var(--axis-${DISPLAY_AXES.indexOf(axis)})` }) as React.CSSProperties;

/** `axes` in display order. */
export const inDisplayOrder = (axes: readonly Axis[]) => DISPLAY_AXES.filter((axis) => axes.includes(axis));

/** `iso` to the minute in the reader's time zone, with its offset, e.g. `2026-11-30 05:47+11:00`, on one line. */
export const LocalTime = ({ iso }: { iso: string }) => <time dateTime={iso}>{localMinute(iso)}</time>;

/** A parameter's label, in its colour. */
export const AxisLabel = ({ axis }: { axis: Axis }) => (
  <span className="axis-label" style={axisStyle(axis)}>
    {AXIS_LABELS[axis]}
  </span>
);

/**
 * A class of a parameter's variants: its names, and a tab of its hash, or of how many hashes or
 * values it pools, dashed if it pools more than one.
 */
export function Pill({ axis, variants }: { axis: Axis; variants: readonly Variant[] }) {
  if (variants.length === 0) return <span className="muted">—</span>;
  const { name, tab, merged, title } = pillText(variants);
  return (
    <span className={`pill${merged ? " merged" : ""}`} style={axisStyle(axis)} title={`${AXIS_LABELS[axis]}\n${title}`}>
      <span className="pill-name">{name}</span>
      <span className="pill-hash">{tab}</span>
    </span>
  );
}

/**
 * A grouping's letter, in its colour: hollow if worked out from only some of its runs. `tip` is
 * shown in a hover card, and `label` read out in its place.
 */
export function Letter({ index, hollow, tip, label, style }: { index: number; hollow?: boolean; tip?: ReactNode; label?: string; style?: React.CSSProperties }) {
  const { props, card } = useHoverCard(tip);
  return (
    <>
      <span
        className={`letter${hollow ? " hollow" : ""}`}
        style={{ "--g": groupingColour(index), ...style } as React.CSSProperties}
        aria-label={label}
        {...props}
      >
        {letter(index)}
      </span>
      {card}
    </>
  );
}

/**
 * A grouping's hover card: its letter, each of `axes` it's compared on as a pill, then `children`,
 * e.g. the value under the pointer.
 */
export function GroupingCard({ grouping, index, axes, children }: { grouping: Grouping; index: number; axes: readonly Axis[]; children?: ReactNode }) {
  return (
    <>
      <div className="card-head">
        <Letter index={index} /> Grouping {letter(index)}
      </div>
      {axes.length > 0 && (
        <dl className="card-params">
          {axes.map((axis) => (
            <Fragment key={axis}>
              <dt>
                <AxisLabel axis={axis} />
              </dt>
              <dd>
                <Pill axis={axis} variants={grouping.variants[axis]} />
              </dd>
            </Fragment>
          ))}
        </dl>
      )}
      {children !== undefined && <div className="card-foot">{children}</div>}
    </>
  );
}

/** A dot per value, on an axis from `lo` to `hi` on `scale`, and a tick at their median. */
export function DotStrip({
  values,
  lo,
  hi,
  colour,
  className = "strip",
  scale = "linear",
  floor,
  tip,
  label,
}: {
  values: readonly number[];
  lo: number;
  hi: number;
  colour?: string;
  className?: string;
  scale?: Scale;
  /** On a log axis, the smallest positive value shown. */
  floor?: number;
  /** Shown in a hover card, and `label` read out in its place. */
  tip?: ReactNode;
  label?: string;
}) {
  const middle = median(values);
  const at = (v: number) => `${percentOn(scale, v, lo, hi, floor)}%`;
  const { props, card } = useHoverCard(tip);
  return (
    <>
      <span className={className} aria-label={label} style={colour === undefined ? undefined : ({ "--g": colour } as React.CSSProperties)} {...props}>
        {values.map((v, i) => (
          <i key={i} style={{ left: at(v) }} />
        ))}
        {middle !== undefined && <b style={{ left: at(middle) }} />}
      </span>
      {card}
    </>
  );
}

/** The time and cost a run reports, as columns and strips: each with a run's value, if it has one. */
export const TIME_AND_COST: { key: string; label: string; of: (run: TaskRun) => number | undefined; show: (n: number) => string }[] = [
  { key: "duration", label: "Duration", of: (run) => run.durationMs, show: duration },
  { key: "tokens", label: "Tokens", of: (run) => run.tokens, show: thousands },
  { key: "cost", label: "Cost", of: (run) => run.costUsd, show: dollars },
];

/** The lowest and highest of `values`, or 0 and 1 if there are none. */
export function rangeOf(values: readonly number[]): [number, number] {
  return values.length ? [Math.min(...values), Math.max(...values)] : [0, 1];
}

/** A metric's name as shown: `<measurement> · <metric>`, and an arrow for which way is better. */
export const metricLabel = ({ measurement, metric }: TaskMetric) => `${measurement} · ${metric}`;
export const betterArrow = ({ better }: TaskMetric) => (better === "higher" ? "↑" : better === "lower" ? "↓" : "");

const iconProps = { width: 14, height: 14, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

/** A cog: the column's pooling options. */
export const CogIcon = () => (
  <svg {...iconProps}>
    <circle cx="8" cy="8" r="2.2" />
    <path d="M12.82 6.67L14.52 7.01L14.52 8.99L12.82 9.33L12.35 10.46L13.32 11.91L11.91 13.32L10.46 12.35L9.33 12.82L8.99 14.52L7.01 14.52L6.67 12.82L5.54 12.35L4.09 13.32L2.68 11.91L3.65 10.46L3.18 9.33L1.48 8.99L1.48 7.01L3.18 6.67L3.65 5.54L2.68 4.09L4.09 2.68L5.54 3.65L6.67 3.18L7.01 1.48L8.99 1.48L9.33 3.18L10.46 3.65L11.91 2.68L13.32 4.09L12.35 5.54Z" />
  </svg>
);

/** A funnel: the column's filter. */
export const FunnelIcon = () => (
  <svg {...iconProps}>
    <path d="M2 3h12l-4.5 5.5V13l-3 1.5v-6z" />
  </svg>
);

/** Up and down arrows: not sorted by. One arrow: sorted that way, up ascending. */
export const SortIcon = ({ dir }: { dir?: 1 | -1 }) => (
  <svg {...iconProps}>
    {dir !== -1 && <path d="M5 13V3M2.5 5.5 5 3l2.5 2.5" />}
    {dir !== 1 && <path d="M11 3v10M8.5 10.5 11 13l2.5-2.5" />}
  </svg>
);

/** Closes what `ref` holds when a click lands outside it, or Escape is pressed. */
export function useDismiss(ref: React.RefObject<HTMLElement | null>, open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (ref.current && !ref.current.contains(target) && !target.closest("[data-anchor]")) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    addEventListener("mousedown", onDown);
    addEventListener("keydown", onKey);
    return () => {
      removeEventListener("mousedown", onDown);
      removeEventListener("keydown", onKey);
    };
  }, [ref, open, close]);
}

