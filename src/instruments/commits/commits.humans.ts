/**
 * Maintained by humans: the `commits` instrument's config, value and docs. Don't change this
 * file; change the instrument, which must match it.
 */
import type { Commit } from "../../domain/declarations.ts";

/**
 * @docs
 * @kind preset
 * @name commits
 * @section declareMeasurement
 * @description
 * The commits the harness made since container start.
 * 
 * Skipped when the
 * workspace isn't a git repository, or has no `refs/thunderjar/start`.
 * 
 * **Value:** `{ sha: string; message: string; files: FileChanges }[]`
*
 * **Default score:** number of commits
 *
 * ```ts
 * export default declareMeasurement({
 *   instrument: "commits",
 *   config: {},
 *   metrics: {
 *     singleCommit: {
 *       score: (v) => v.length === 1,
 *       stat: "rate",
 *       better: "higher",
 *     },
 *     containsFooBarBiz: {
 *       score: (v) => v.some((commit) => commit.message.includes("foo bar biz")),
 *       stat: "rate",
 *       better: "higher",
 *     },
 *   },
 * });
 * ```
 */
export type CommitsConfig = Record<string, never>;

export type CommitsValue = Commit[];
