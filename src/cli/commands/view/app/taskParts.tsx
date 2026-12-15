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
import { useEffect } from "react";
import type { Axis } from "../../../../config/permutations.ts";
import { dollars, duration, thousands } from "../../../format.ts";
import type { TaskMetric, TaskRun } from "./taskRuns.ts";
import { groupingColour, letter, median, percentAlong, pillText, type Variant } from "./groupings.ts";

/** The axes in the order the pages show them, each with its label and colour. */
export const DISPLAY_AXES: Axis[] = ["baseImage", "codeState", "promptSet", "initialPrompt", "harnessModel"];

export const AXIS_LABELS: Record<Axis, string> = {
  baseImage: "Base image",
  codeState: "Code state",
  promptSet: "Prompt set",
  initialPrompt: "Initial prompt",
  harnessModel: "Harness · model",
};

/** The CSS of `axis`'s colour, for its pills and labels. */
export const axisStyle = (axis: Axis) => ({ "--c": `var(--axis-${DISPLAY_AXES.indexOf(axis)})` }) as React.CSSProperties;

/** `axes` in display order. */
export const inDisplayOrder = (axes: readonly Axis[]) => DISPLAY_AXES.filter((axis) => axes.includes(axis));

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

/** A grouping's letter, in its colour: hollow if worked out from only some of its runs. */
export function Letter({ index, hollow, title, style }: { index: number; hollow?: boolean; title?: string; style?: React.CSSProperties }) {
  return (
    <span className={`letter${hollow ? " hollow" : ""}`} style={{ "--g": groupingColour(index), ...style } as React.CSSProperties} title={title}>
      {letter(index)}
    </span>
  );
}

/** A dot per value, on an axis from `lo` to `hi`, and a tick at their median. */
export function DotStrip({ values, lo, hi, colour, className = "strip" }: { values: readonly number[]; lo: number; hi: number; colour?: string; className?: string }) {
  const middle = median(values);
  return (
    <span className={className} style={colour === undefined ? undefined : ({ "--g": colour } as React.CSSProperties)}>
      {values.map((v, i) => (
        <i key={i} style={{ left: `${percentAlong(v, lo, hi)}%` }} />
      ))}
      {middle !== undefined && <b style={{ left: `${percentAlong(middle, lo, hi)}%` }} />}
    </span>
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
    <path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4" />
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

