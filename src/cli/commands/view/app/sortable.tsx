/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

// Tables sorted by a column: click a column's heading to sort by it, again to reverse it. Only the
// rows the table was given are sorted, e.g. one page of a paged list.
import { useState } from "react";
import { compareSortValues } from "./groupings.ts";
import { SortIcon } from "./taskParts.tsx";

/** The column sorted by, and which way: 1 ascending, -1 descending. */
export type SortBy = { key: string; dir: 1 | -1 };

/** A row's value in a column: a number or text, or undefined if it has none, which sorts last. */
export type SortValue = number | string | undefined;

/** `rows` by `valueOf`, `dir` 1 ascending, -1 descending: text in natural order, rows without a value last. Ties keep their order. */
export function sortRows<T>(rows: readonly T[], valueOf: (row: T) => SortValue, dir: 1 | -1): T[] {
  return rows.toSorted((a, b) => {
    const x = valueOf(a);
    const y = valueOf(b);
    if (x === undefined || y === undefined) return x === y ? 0 : x === undefined ? 1 : -1;
    return compareSortValues(x, y) * dir;
  });
}

/** The sort after clicking `key`'s heading: reversed if sorted by it already, else by it, `first` way. */
export const nextSort = (current: SortBy | undefined, key: string, first: 1 | -1): SortBy =>
  current?.key === key ? { key, dir: current.dir === 1 ? -1 : 1 } : { key, dir: first };

/** A column of a sortable table: its value in a row, and which way a first click sorts, numbers largest first by default. */
export type SortColumn<T> = { value: (row: T) => SortValue; first?: 1 | -1 };

/**
 * `rows` sorted by the column clicked, and the heading of each column, which sorts by it. Unsorted
 * until one is clicked.
 */
export function useSortable<T>(rows: readonly T[], columns: Record<string, SortColumn<T>>) {
  const [sort, setSort] = useState<SortBy | undefined>();
  const column = sort === undefined ? undefined : columns[sort.key];
  const sorted = sort === undefined || column === undefined ? [...rows] : sortRows(rows, column.value, sort.dir);
  /** `key`'s heading: its label, and the sort arrow, a button. */
  const heading = (key: string, label: React.ReactNode, props: React.ThHTMLAttributes<HTMLTableCellElement> = {}) => {
    const on = sort?.key === key;
    const name = typeof label === "string" ? label : key;
    const title = on ? `Sorted by ${name}, ${sort.dir > 0 ? "ascending" : "descending"}. Click to reverse.` : `Sort by ${name}`;
    return (
      <th {...props} aria-sort={on ? (sort.dir > 0 ? "ascending" : "descending") : undefined}>
        <button type="button" className={`sort-heading${on ? " on" : ""}`} title={title} onClick={() => setSort(nextSort(sort, key, columns[key]?.first ?? -1))}>
          {label}
          <SortIcon dir={on ? sort.dir : undefined} />
        </button>
      </th>
    );
  };
  return { sorted, heading };
}
