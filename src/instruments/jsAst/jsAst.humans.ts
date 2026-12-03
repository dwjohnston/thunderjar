/**
 * Maintained by humans: the `jsAst` instrument's config, value and docs. Don't change this
 * file; change the instrument, which must match it.
 */
/**
 * @docs
 * @kind preset
 * @name jsAst
 * @section declareMeasurement
 * @description
 * For each JavaScript or TypeScript file matching `glob`, how many syntax tree nodes each of
 * `selectors` matches. Sorted by path. A file that doesn't parse counts 0 for each, and has
 * `parseError`. A metric needs a `score` of its own.
 *
 * **Value:** `{ file: string; matches: Record<string, number>; parseError?: string }[]`
 *
 * ```ts
 * export default declareMeasurement({
 *   instrument: "jsAst",
 *   config: { glob: "src/**\/*.ts", selectors: { anys: "TSAnyKeyword" } },
 *   metrics: { anys: { score: (v) => v.reduce((n, f) => n + (f.matches.anys ?? 0), 0), stat: "mean", better: "lower" } },
 * });
 * ```
 *
 * ```ts
 * // src/parse.ts
 * export function parse(input: any): any {
 *   return JSON.parse(input);
 * }
 * ```
 *
 * ```ts
 * // src/format.ts
 * export function format(value: unknown): string {
 *   return String(value);
 * }
 * ```
 *
 * The value for these two files, and `anys` scores 2:
 *
 * ```ts
 * [
 *   { file: "src/format.ts", matches: { anys: 0 } },
 *   { file: "src/parse.ts", matches: { anys: 2 } },
 * ]
 * ```
 */
/**
 * @docs
 * @name glob
 * @type {string}
 * @description
 * The files to parse.
 */
/**
 * @docs
 * @name selectors
 * @type {Record<string, string>}
 * @description
 * [esquery](https://github.com/estools/esquery) selectors, by name, e.g. `{ anys: "TSAnyKeyword"
 * }`.
 */
export type JsAstConfig = { glob: string; selectors: Record<string, string> };

export type JsAstValue = { file: string; matches: Record<string, number>; parseError?: string }[];
