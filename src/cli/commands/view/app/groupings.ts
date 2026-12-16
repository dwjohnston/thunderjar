/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

// The task page's logic, apart from React so it can be tested: a task's container runs pooled
// into groupings, by their five parameters after any variants treated as the same, the links
// between the groupings page and the comparison page, and how a comparison's measurements are
// worked out. Nothing here reads the network or the clock.
import { abbreviateHash, AXES, type Axis } from "../../../../config/permutations.ts";
import type { TaskMetric, TaskRun } from "./taskRuns.ts";

// ---------------------------------------------------------------------------------------------
// Variants: one parameter's value, by name and hash

/** One value an axis was run with: a name, its parameter hash, and for harnessModel, the model ID. */
export type Variant = { axis: Axis; name: string; hash: string; modelId?: string; key: string };

/** A variant's identity: `name@hash`, and `/modelId` for harnessModel, whose hash doesn't cover the model. */
export const variantKey = (name: string, hash: string, modelId?: string) => `${name}@${hash}${modelId === undefined ? "" : `/${modelId}`}`;

/** `run`'s variant of `axis`. */
export function variantOf(run: TaskRun, axis: Axis): Variant {
  const { name, hash } = run.parameters[axis];
  const modelId = axis === "harnessModel" ? run.modelId : undefined;
  return { axis, name, hash, ...(modelId === undefined ? {} : { modelId }), key: variantKey(name, hash, modelId) };
}

/** Each variant of `axis` in `runs`, by name then hash, with how many runs it has. */
export function variantsOf(runs: readonly TaskRun[], axis: Axis): (Variant & { runs: number })[] {
  const found = new Map<string, Variant & { runs: number }>();
  for (const run of runs) {
    const variant = variantOf(run, axis);
    const seen = found.get(variant.key);
    if (seen) seen.runs++;
    else found.set(variant.key, { ...variant, runs: 1 });
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name) || a.hash.localeCompare(b.hash) || (a.modelId ?? "").localeCompare(b.modelId ?? ""));
}

// ---------------------------------------------------------------------------------------------
// Items: a variant as a link names it

/** A variant as a link names it: its name, its hash or a prefix of it, and for harnessModel, the model ID. */
export type Item = { name: string; hash: string; modelId?: string };

/** `name@hash8`, or `name@hash8/modelId`, its name and model ID URI-encoded so `@ / , ; :` stay separators. */
export const formatItem = ({ name, hash, modelId }: Item) =>
  `${encodeURIComponent(name)}@${abbreviateHash(hash)}${modelId === undefined ? "" : `/${encodeURIComponent(modelId)}`}`;

/** The item `text` names, or undefined if it isn't one. */
export function parseItem(text: string): Item | undefined {
  const at = text.indexOf("@");
  if (at <= 0) return undefined;
  const rest = text.slice(at + 1);
  const slash = rest.indexOf("/");
  const hash = slash === -1 ? rest : rest.slice(0, slash);
  if (!/^[0-9a-f]+$/.test(hash)) return undefined;
  try {
    const name = decodeURIComponent(text.slice(0, at));
    return slash === -1 ? { name, hash } : { name, hash, modelId: decodeURIComponent(rest.slice(slash + 1)) };
  } catch {
    return undefined;
  }
}

/** Items joined by commas: more than one means they're treated as the same. */
export const formatItems = (items: readonly Item[]) => items.map(formatItem).join(",");

/** The items of a value, leaving out any that aren't one. */
export const parseItems = (text: string) => text.split(",").flatMap((part) => parseItem(part) ?? []);

/** Whether `item` names `variant`: the same name and model ID, and a hash that starts with the item's. */
export const itemNames = (item: Item, variant: Variant) =>
  item.name === variant.name && variant.hash.startsWith(item.hash) && (item.modelId === undefined || item.modelId === variant.modelId);

// ---------------------------------------------------------------------------------------------
// Treating variants as the same

/** Variants of one axis treated as the same, by key. */
export type Merge = { axis: Axis; keys: string[] };

/**
 * `merges` with `keys` of `axis` treated as the same: any merge of that axis sharing a key with
 * them is folded in, so each variant is in one merge at most. Fewer than two keys changes nothing.
 */
export function addMerge(merges: readonly Merge[], axis: Axis, keys: readonly string[]): Merge[] {
  let joined = new Set(keys);
  if (joined.size < 2) return [...merges];
  const kept: Merge[] = [];
  for (const merge of merges) {
    if (merge.axis === axis && merge.keys.some((key) => joined.has(key))) joined = new Set([...joined, ...merge.keys]);
    else kept.push(merge);
  }
  return [...kept, { axis, keys: [...joined].sort() }];
}

/** Each variant key of `axis`'s variants mapped to its class: the sorted keys treated as the same as it, itself included. */
export function classesOf(variants: readonly Variant[], merges: readonly Merge[]): Map<string, string[]> {
  const classes = new Map<string, string[]>(variants.map((v) => [v.key, [v.key]]));
  for (const { keys } of merges) {
    const present = keys.filter((key) => classes.has(key)).sort();
    if (present.length > 1) for (const key of present) classes.set(key, present);
  }
  return classes;
}

// ---------------------------------------------------------------------------------------------
// Groupings

/** Container runs whose five parameters are the same, after merges: each axis's class of variants. */
export type Grouping = { key: string; variants: Record<Axis, Variant[]>; runs: TaskRun[] };

/** `runs` pooled into groupings, after `merges`, most runs first. Which execution a run came from doesn't matter. */
export function groupingsOf(runs: readonly TaskRun[], merges: readonly Merge[]): Grouping[] {
  const byKey = new Map<string, Variant>();
  const classes = new Map<Axis, Map<string, string[]>>();
  for (const axis of AXES) {
    const variants = variantsOf(runs, axis);
    for (const v of variants) byKey.set(`${axis}|${v.key}`, v);
    classes.set(axis, classesOf(variants, merges.filter((m) => m.axis === axis)));
  }
  const groupings = new Map<string, Grouping>();
  for (const run of runs) {
    const ofAxis = AXES.map((axis) => classes.get(axis)!.get(variantOf(run, axis).key)!);
    const key = ofAxis.map((keys) => keys.join(",")).join("|");
    let grouping = groupings.get(key);
    if (grouping === undefined) {
      const variants = Object.fromEntries(AXES.map((axis, i) => [axis, ofAxis[i]!.map((k) => byKey.get(`${axis}|${k}`)!)])) as Record<Axis, Variant[]>;
      grouping = { key, variants, runs: [] };
      groupings.set(key, grouping);
    }
    grouping.runs.push(run);
  }
  return [...groupings.values()].sort((a, b) => b.runs.length - a.runs.length || a.key.localeCompare(b.key));
}

/** The keys of a class of variants, as one string. */
const classKey = (variants: readonly Variant[]) => variants.map((v) => v.key).join(",");

/** The axes whose class differs between `groupings`, and those that are the same in every one, in AXES order. */
export function splitAxes(groupings: readonly Pick<Grouping, "variants">[]): { varying: Axis[]; same: Axis[] } {
  const varying = AXES.filter((axis) => new Set(groupings.map((g) => classKey(g.variants[axis]))).size > 1);
  return { varying, same: AXES.filter((axis) => !varying.includes(axis)) };
}

/** What a pill shows of a class of variants: its names, and a hash, or how many hashes or values it pools. */
export function pillText(variants: readonly Variant[]): { name: string; tab: string; merged: boolean; title: string } {
  const names = [...new Set(variants.map((v) => v.name))];
  const tab = variants.length === 1 ? abbreviateHash(variants[0]!.hash) : names.length === 1 ? `${variants.length} hashes` : `${variants.length} values`;
  const title = variants.map((v) => `${v.name} @ ${abbreviateHash(v.hash)}${v.modelId === undefined ? "" : ` · ${v.modelId}`}`).join("\n");
  return { name: names.join(" ≈ "), tab, merged: variants.length > 1, title };
}

// ---------------------------------------------------------------------------------------------
// Links

/** A column the groupings are sorted by, and which way: 1 ascending, -1 descending. */
export type Sort = { key: string; dir: 1 | -1 };

/** The groupings' order before any column is picked: most runs first. */
export const DEFAULT_SORT: Sort = { key: "runs", dir: -1 };

/** What a grouping's `axis` sorts by: its variants' names, then hashes, e.g. `agents-md@a83a541d`. */
export const axisSortKey = (grouping: Grouping, axis: Axis) =>
  grouping.variants[axis]
    .map((v) => `${v.name}@${v.hash}`)
    .toSorted()
    .join(",");

/** Compares two sort values: numbers as numbers, text in natural order, e.g. `node9` before `node20`. */
export const compareSortValues = (a: number | string, b: number | string) =>
  typeof a === "string" || typeof b === "string" ? String(a).localeCompare(String(b), undefined, { numeric: true }) : a === b ? 0 : a < b ? -1 : 1;

// ---------------------------------------------------------------------------------------------
// Filters: variants whose container runs are left out

/** The variants of `axis` filtered out, by key. They're raw variants, never pooled ones. */
export type Filter = { axis: Axis; keys: string[] };

/** `filters` with `axis`'s filtered-out variants replaced by `keys`; none drops its filter. */
export function setFilter(filters: readonly Filter[], axis: Axis, keys: readonly string[]): Filter[] {
  const rest = filters.filter((f) => f.axis !== axis);
  return keys.length ? [...rest, { axis, keys: [...keys] }] : rest;
}

/** `runs` without those of any variant `filters` leaves out. */
export const filterRuns = (runs: readonly TaskRun[], filters: readonly Filter[]) =>
  runs.filter((run) => filters.every(({ axis, keys }) => !keys.includes(variantOf(run, axis).key)));

/** `merges` after filtering out `keys` of `axis`: if any of them is pooled, every pool of `axis` goes. */
export const mergesAfterFilter = (merges: readonly Merge[], axis: Axis, keys: readonly string[]): Merge[] =>
  merges.some((m) => m.axis === axis && m.keys.some((k) => keys.includes(k))) ? merges.filter((m) => m.axis !== axis) : [...merges];

/** The filters `items` name, among `runs`' variants. */
export function filtersFromItems(runs: readonly TaskRun[], named: readonly { axis: Axis; items: readonly Item[] }[]): Filter[] {
  let filters: Filter[] = [];
  for (const { axis, items } of named) {
    const keys = variantsOf(runs, axis)
      .filter((v) => items.some((item) => itemNames(item, v)))
      .map((v) => v.key);
    filters = setFilter(filters, axis, keys);
  }
  return filters;
}

/** The filters in the groupings page's query, as items. */
export const parseTaskFilters = (query: string) => pairsOf(query).flatMap(([key, value]) => (key === "hide" ? (parseAxisValue(value!) ?? []) : []));

/**
 * The groupings page of `task`, with `merges` as `same` values, a sort other than the default as `sort`,
 * and `filters`' variants as `hide` values: `#/task/is-prime?same=promptSet:a@1,a@2&sort=promptSet:asc&hide=baseImage:b@3`.
 */
export function taskHash(
  task: string,
  merges: readonly { axis: Axis; items: readonly Item[] }[],
  sort: Sort = DEFAULT_SORT,
  filters: readonly { axis: Axis; items: readonly Item[] }[] = [],
): string {
  const query = merges.filter((m) => m.items.length > 1).map((m) => `same=${m.axis}:${formatItems(m.items)}`);
  for (const f of filters) if (f.items.length) query.push(`hide=${f.axis}:${formatItems(f.items)}`);
  if (sort.key !== DEFAULT_SORT.key || sort.dir !== DEFAULT_SORT.dir) query.push(`sort=${encodeURIComponent(sort.key)}:${sort.dir > 0 ? "asc" : "desc"}`);
  return `#/task/${encodeURIComponent(task)}${query.length ? `?${query.join("&")}` : ""}`;
}

const isAxis = (text: string): text is Axis => (AXES as readonly string[]).includes(text);

/** `axis:items`, or undefined if it isn't one. */
function parseAxisValue(text: string): { axis: Axis; items: Item[] } | undefined {
  const colon = text.indexOf(":");
  const axis = text.slice(0, colon);
  if (colon === -1 || !isAxis(axis)) return undefined;
  const items = parseItems(text.slice(colon + 1));
  return items.length ? { axis, items } : undefined;
}

/** The `k=v` pairs of a query, values left encoded: items decode their own parts. */
const pairsOf = (query: string) =>
  query
    .split("&")
    .filter(Boolean)
    .map((pair) => {
      const eq = pair.indexOf("=");
      return eq === -1 ? [pair, ""] : [pair.slice(0, eq), pair.slice(eq + 1)];
    });

/** The merges in the groupings page's query, as items. */
export const parseTaskQuery = (query: string) => pairsOf(query).flatMap(([key, value]) => (key === "same" ? (parseAxisValue(value!) ?? []) : []));

/** The sort in the groupings page's query, or the default. */
export function parseTaskSort(query: string): Sort {
  const value = pairsOf(query).find(([key]) => key === "sort")?.[1];
  const match = value === undefined ? null : /^(.+):(asc|desc)$/.exec(value);
  return match ? { key: decodeURIComponent(match[1]!), dir: match[2] === "asc" ? 1 : -1 } : DEFAULT_SORT;
}

/** The merges `items` name, among `runs`' variants. */
export function mergesFromItems(runs: readonly TaskRun[], named: readonly { axis: Axis; items: readonly Item[] }[]): Merge[] {
  let merges: Merge[] = [];
  for (const { axis, items } of named) {
    const keys = variantsOf(runs, axis)
      .filter((v) => items.some((item) => itemNames(item, v)))
      .map((v) => v.key);
    merges = addMerge(merges, axis, keys);
  }
  return merges;
}

/** Each merge as items, for a link. */
export function mergesAsItems(runs: readonly TaskRun[], merges: readonly Merge[]): { axis: Axis; items: Item[] }[] {
  return merges.map(({ axis, keys }) => {
    const variants = variantsOf(runs, axis);
    return { axis, items: keys.flatMap((key) => variants.find((v) => v.key === key) ?? []) };
  });
}

/** A comparison, as its link gives it: each grouping's items by axis, the ones it shares with the rest included. */
export type ComparisonQuery = { groupings: Partial<Record<Axis, Item[]>>[]; measurements?: string[]; view?: "dots" | "table" };

/**
 * The comparison page of `groupings`, in order: each axis the same in all of them as its own key,
 * and each grouping as a `g` of the axes that differ, `axis:items` joined by `;`.
 */
export function compareHash(task: string, groupings: readonly Pick<Grouping, "variants">[], options: { measurements?: readonly string[]; view?: "dots" | "table" } = {}): string {
  const { varying, same } = splitAxes(groupings);
  const parts = [
    ...same.map((axis) => `${axis}=${formatItems(groupings[0]!.variants[axis])}`),
    ...groupings.map((g) => `g=${varying.map((axis) => `${axis}:${formatItems(g.variants[axis])}`).join(";")}`),
  ];
  if (options.measurements !== undefined) parts.push(`m=${options.measurements.map(encodeURIComponent).join(",")}`);
  if (options.view === "table") parts.push("view=table");
  return `#/task/${encodeURIComponent(task)}/compare?${parts.join("&")}`;
}

/** A comparison link's query. */
export function parseCompareQuery(query: string): ComparisonQuery {
  const shared: Partial<Record<Axis, Item[]>> = {};
  const own: Partial<Record<Axis, Item[]>>[] = [];
  let measurements: string[] | undefined;
  let view: "dots" | "table" | undefined;
  for (const [key, value] of pairsOf(query)) {
    if (isAxis(key!)) shared[key] = parseItems(value!);
    else if (key === "g") own.push(Object.fromEntries(value!.split(";").flatMap((part) => parseAxisValue(part) ?? []).map(({ axis, items }) => [axis, items])));
    else if (key === "m") measurements = value === "" ? [] : value!.split(",").map((m) => decodeURIComponent(m));
    else if (key === "view" && (value === "table" || value === "dots")) view = value;
  }
  return { groupings: own.map((g) => ({ ...shared, ...g })), ...(measurements === undefined ? {} : { measurements }), ...(view === undefined ? {} : { view }) };
}

/** A comparison's query with its view settings replaced: the measurements shown, and dots or table. */
export function withViewSettings(query: string, measurements: readonly string[], view: "dots" | "table"): string {
  const kept = query.split("&").filter((pair) => pair !== "" && !pair.startsWith("m=") && !pair.startsWith("view="));
  return [...kept, `m=${measurements.map(encodeURIComponent).join(",")}`, ...(view === "table" ? ["view=table"] : [])].join("&");
}

/** Each axis value of a comparison with more than one item: the merges the groupings page rebuilds. */
export function mergesOfQuery({ groupings }: ComparisonQuery): { axis: Axis; items: Item[] }[] {
  const seen = new Set<string>();
  return groupings.flatMap((g) =>
    AXES.flatMap((axis) => {
      const items = g[axis];
      if (items === undefined || items.length < 2) return [];
      const id = `${axis}:${formatItems(items)}`;
      if (seen.has(id)) return [];
      seen.add(id);
      return [{ axis, items }];
    }),
  );
}

/** An item that names more than one variant, so the link can't say which it means. */
export type Ambiguity = { axis: Axis; item: Item; matches: Variant[] };

/** A comparison's groupings, found among the task's runs, and the items that name no variant or more than one. */
export type ResolvedComparison = { groupings: Grouping[]; ambiguous: Ambiguity[]; unknown: { axis: Axis; item: Item }[] };

/**
 * `query`'s groupings among `runs`: a run is in a grouping if, on every axis the grouping names,
 * one of its items names the run's variant. An axis a grouping doesn't name matches any variant.
 */
export function resolveComparison(runs: readonly TaskRun[], query: ComparisonQuery): ResolvedComparison {
  const variants = new Map(AXES.map((axis) => [axis, variantsOf(runs, axis)]));
  const ambiguous: Ambiguity[] = [];
  const unknown: { axis: Axis; item: Item }[] = [];
  const checked = new Set<string>();
  for (const g of query.groupings) {
    for (const axis of AXES) {
      for (const item of g[axis] ?? []) {
        const id = `${axis}:${formatItem(item)}`;
        if (checked.has(id)) continue;
        checked.add(id);
        const matches = variants.get(axis)!.filter((v) => itemNames(item, v));
        const hashes = new Set(matches.map((v) => v.hash));
        if (matches.length === 0) unknown.push({ axis, item });
        else if (hashes.size > 1) ambiguous.push({ axis, item, matches });
      }
    }
  }
  const groupings = query.groupings.map((g, i): Grouping => {
    const ofAxis = Object.fromEntries(
      AXES.map((axis) => {
        const items = g[axis];
        return [axis, items === undefined ? variants.get(axis)! : variants.get(axis)!.filter((v) => items.some((item) => itemNames(item, v)))];
      }),
    ) as unknown as Record<Axis, Variant[]>;
    const keys = new Map(AXES.map((axis) => [axis, new Set(ofAxis[axis].map((v) => v.key))]));
    const members = runs.filter((run) => AXES.every((axis) => keys.get(axis)!.has(variantOf(run, axis).key)));
    // Only the variants its runs have: an item that names nothing shows as nothing.
    const variantsShown = Object.fromEntries(AXES.map((axis) => [axis, ofAxis[axis].filter((v) => members.some((run) => variantOf(run, axis).key === v.key))])) as Record<Axis, Variant[]>;
    return { key: String(i), variants: variantsShown, runs: members };
  });
  return { groupings, ambiguous, unknown };
}

// ---------------------------------------------------------------------------------------------
// Values

/** The middle value, or the mean of the two middle values. */
export function median(values: readonly number[]): number | undefined {
  if (values.length === 0) return undefined;
  const sorted = values.toSorted((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

const mean = (values: readonly number[]) => values.reduce((a, b) => a + b, 0) / values.length;

/** A metric of booleans, `rate` or `count`, is shown as a rate; any other as a number. */
export type MetricKind = "rate" | "number";
export const kindOf = (stat: string): MetricKind => (stat === "rate" || stat === "count" ? "rate" : "number");

/**
 * A grouping's value of `metric`, over the runs that have it, and how many do: a rate for a metric
 * of booleans, else its statistic, a `sum` as a mean, since groupings differ in size. A run without
 * it is left out, never counted as a failure.
 */
export function groupingValue(metric: Pick<TaskMetric, "key" | "stat">, runs: readonly TaskRun[]): { value?: number; covered: number; runs: number } {
  const values = runs.flatMap((run) => run.values[metric.key] ?? []);
  if (values.length === 0) return { covered: 0, runs: runs.length };
  const value =
    kindOf(metric.stat) === "rate" || metric.stat === "mean" || metric.stat === "sum"
      ? mean(values)
      : metric.stat === "median"
        ? median(values)!
        : metric.stat === "min"
          ? Math.min(...values)
          : metric.stat === "max"
            ? Math.max(...values)
            : mean(values);
  return { value, covered: values.length, runs: runs.length };
}

/** A value as shown: a rate as a whole percentage, a number to one decimal place at most. */
export const showValue = (kind: MetricKind, value: number) => (kind === "rate" ? `${Math.round(value * 100)}%` : String(+value.toFixed(1)));

/** One measurement across a comparison's groupings. */
export type MeasurementRow = {
  metric: TaskMetric;
  kind: MetricKind;
  /** Each grouping's value, or undefined if none of its runs has it. */
  values: (number | undefined)[];
  covered: number[];
  runs: number[];
  /** The axis it's drawn on: 0 to 1 for a rate, else the lowest to highest single run. */
  lo: number;
  hi: number;
  /** The gap between the highest and lowest grouping, as a share of the axis: for sorting only. -1 with fewer than two with data. */
  spread: number;
  /** The grouping whose value is best, if the metric has a direction, at least two groupings have data, and it's the only best. */
  best?: number;
};

/** `metric` across groupings of `runs`, each a list of runs. */
export function measurementRow(metric: TaskMetric, groupings: readonly (readonly TaskRun[])[]): MeasurementRow {
  const kind = kindOf(metric.stat);
  const of = groupings.map((runs) => groupingValue(metric, runs));
  const values = of.map((v) => v.value);
  const singles = groupings.flatMap((runs) => runs.flatMap((run) => run.values[metric.key] ?? []));
  const [lo, hi] = kind === "rate" ? [0, 1] : singles.length ? [Math.min(...singles), Math.max(...singles)] : [0, 1];
  const known = values.filter((v): v is number => v !== undefined);
  const spread = known.length < 2 ? -1 : (Math.max(...known) - Math.min(...known)) / (hi - lo || 1);
  let best: number | undefined;
  if (metric.better !== undefined && known.length >= 2) {
    const target = metric.better === "higher" ? Math.max(...known) : Math.min(...known);
    if (known.filter((v) => v === target).length === 1) best = values.indexOf(target);
  }
  return { metric, kind, values, covered: of.map((v) => v.covered), runs: of.map((v) => v.runs), lo, hi, spread, ...(best === undefined ? {} : { best }) };
}

/** Rows biggest difference first, then by key. */
export const byDifference = (rows: readonly MeasurementRow[]) => rows.toSorted((a, b) => b.spread - a.spread || a.metric.key.localeCompare(b.metric.key));

/** A step of 1, 2 or 5 times a power of ten, at least `rough`. */
export function niceStep(rough: number): number {
  if (!(rough > 0)) return 1;
  const power = 10 ** Math.floor(Math.log10(rough));
  const f = rough / power;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * power;
}

/** The labelled ticks of an axis from `lo` to `hi`: quarters for a rate, round numbers for the rest. */
export function axisTicks(kind: MetricKind, lo: number, hi: number): number[] {
  if (kind === "rate") return [0, 0.25, 0.5, 0.75, 1];
  if (hi <= lo) return [lo];
  const step = niceStep((hi - lo) / 4);
  const ticks: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) ticks.push(+v.toFixed(6));
  return ticks.length ? ticks : [lo];
}

/** Where `value` falls between `lo` and `hi`, from 0 to 100. */
export const percentAlong = (value: number, lo: number, hi: number) => ((value - lo) / (hi - lo || 1)) * 100;

/** How an axis spreads its values: evenly, or by ratio, so 1, 10 and 100 are equal steps apart. */
export type Scale = "linear" | "log";

/**
 * How far along, from 0 to 100, `value` is on an axis from `lo` to `hi` on `scale`. On a log axis,
 * values below `floor`, the smallest positive value to show, sit at its start: log has no zero.
 */
export function percentOn(scale: Scale, value: number, lo: number, hi: number, floor = lo > 0 ? lo : hi > 0 ? hi / 1000 : 1): number {
  if (scale === "linear") return percentAlong(value, lo, hi);
  const at = (v: number) => Math.log(Math.max(v, floor));
  return percentAlong(at(value), at(lo), at(hi));
}

/** The model ID to show beside a variant's name: none if the name already ends with it. */
export const extraModelId = (name: string, modelId: string): string | undefined => (name.endsWith(modelId) ? undefined : modelId);

/** Each parameter's label, as the pages show it. */
export const AXIS_LABELS: Record<Axis, string> = {
  baseImage: "Base image",
  codeState: "Code state",
  promptSet: "Prompt set",
  initialPrompt: "Initial prompt",
  harnessModel: "Harness · model",
};

/** A grouping's tooltip: `heading`, then each of `axes` it's compared on, a line each, e.g. `Prompt set: agents-md`. */
export const varyingTitle = (grouping: Grouping, axes: readonly Axis[], heading: string) =>
  [heading, ...axes.map((axis) => `${AXIS_LABELS[axis]}: ${pillText(grouping.variants[axis]).name}`)].join("\n");

/**
 * A row for each of `positions` (0 to 100), so marks closer than `gap` never share a row: each
 * takes the lowest row whose marks are all far enough away. So no mark hides another.
 */
export function stackRows(positions: readonly (number | undefined)[], gap: number): number[] {
  const rows: number[][] = [];
  const placed = positions.map(() => 0);
  const order = positions.map((p, i) => [p, i] as const).filter((e): e is readonly [number, number] => e[0] !== undefined).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  for (const [position, i] of order) {
    let row = rows.findIndex((marks) => marks.every((m) => Math.abs(m - position) >= gap));
    if (row === -1) row = rows.push([]) - 1;
    rows[row]!.push(position);
    placed[i] = row;
  }
  return placed;
}

/** A grouping's letter, by its place: A to Z, then AA, AB… */
export const letter = (i: number): string => (i < 26 ? String.fromCharCode(65 + i) : letter(Math.floor(i / 26) - 1) + letter(i % 26));

/** A grouping's colour, by its place. */
export const GROUPING_COLOURS = ["#3f6fb5", "#d0782a", "#4f9a57", "#b24c86", "#6a58b8", "#2a9a9a", "#9a7b2f", "#c0504d"];
export const groupingColour = (i: number) => GROUPING_COLOURS[i % GROUPING_COLOURS.length]!;

/** The metrics shown as columns by default: the first two with a direction, else the first two. */
export function defaultColumns(metrics: readonly TaskMetric[]): string[] {
  const directed = metrics.filter((m) => m.better !== undefined);
  return (directed.length ? directed : metrics).slice(0, 2).map((m) => m.key);
}
