/**
 * Maintained by humans: the `commits` instrument's config, value and docs. Don't change this
 * file; change the instrument, which must match it.
 */
import type { Commit } from "../../api/declarations.ts";

/**
 * @docs
 * @kind preset
 * @name commits
 * @section declareMeasurement
 * @description
 * The commits the harness made since the start, `refs/thunderjar/start` to `HEAD`, oldest first,
 * each with its `sha`, `message` and `files`. Uncommitted changes aren't in it. Skipped when the
 * workspace isn't a git repository, or has no `refs/thunderjar/start`. A metric needs a `score` of
 * its own.
 *
 * **Value:** `{ sha: string; message: string; files: FileChanges }[]`
 *
 * ```ts
 * export default declareMeasurement({
 *   instrument: "commits",
 *   config: {},
 *   metrics: { committed: { score: (v) => v.length > 0, stat: "rate", better: "higher" } },
 * });
 * ```
 */
export type CommitsConfig = Record<string, never>;

export type CommitsValue = Commit[];
