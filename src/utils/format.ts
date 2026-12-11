// Generic text formatting: counts, durations, money, dates. Pure.
import { type Paint, plain } from "./colour.ts";

/** A count with thousands separators, e.g. `12,480`. */
export const thousands = (n: number) => Math.round(n).toLocaleString("en-US");

/**
 * A variable and its value, `NAME=value`, the value in JSON's quotes if it has anything a list of
 * them, comma-separated, could misread: a space, a comma, a quote, a backslash or a `$`.
 */
export const envEntry = (name: string, value: string) => `${name}=${/^[\w./:@%+=-]*$/.test(value) ? value : JSON.stringify(value)}`;

/** `ms` as minutes and seconds, e.g. `0:31`, or with hours once it's that long, e.g. `1:02:05`. */
export function duration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  const ss = String(seconds % 60).padStart(2, "0");
  if (seconds < 3600) return `${Math.floor(seconds / 60)}:${ss}`;
  return `${Math.floor(seconds / 3600)}:${String(Math.floor(seconds / 60) % 60).padStart(2, "0")}:${ss}`;
}

/** Dollars to three places, e.g. `$0.061`, and anything above nothing but below a tenth of a cent as `<$0.001`. */
export const dollars = (usd: number) => (usd > 0 && usd < 0.0005 ? "<$0.001" : `$${usd.toFixed(3)}`);

/** `n` and `noun`, plural unless `n` is 1, e.g. `2 permutations`. */
export const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

/** `iso` in UTC, to the minute, e.g. `2026-10-01 10:12`. */
export const minute = (iso: string) => new Date(iso).toISOString().slice(0, 16).replace("T", " ");

/** A number as it is, or to `places` decimal places. */
export const decimal = (n: number, places?: number) => (places === undefined ? String(n) : n.toFixed(places));

/** A value as recorded or combined; a record of numbers as `{passed: 3, failed: 2}`. */
export function showValue(value: unknown, places?: number, paint: Paint = plain): string {
  if (value === true) return paint.green("true");
  if (value === false) return paint.red("false");
  if (typeof value === "number") return decimal(value, places);
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    const entries = Object.entries(value).map(([key, v]) => `${key}: ${typeof v === "number" ? decimal(v, places) : JSON.stringify(v)}`);
    return `{${entries.join(", ")}}`;
  }
  return JSON.stringify(value) ?? String(value);
}
