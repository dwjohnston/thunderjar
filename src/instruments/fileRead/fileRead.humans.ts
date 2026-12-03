/**
 * Maintained by humans: the `fileRead` instrument's config, value and docs. Don't change this
 * file; change the instrument, which must match it.
 */
/**
 * @docs
 * @kind preset
 * @name fileRead
 * @section declareMeasurement
 * @description
 * Whether the harness read a file matching each of `paths`, e.g. `{ "AGENTS.md": true }`. A file
 * counts as read when a `read` or `search` [tool call](/configuration/reference/harness-models#collecttoolcalls) names it, or a shell command reads it with a
 * program such as `cat`, `head`, `sed` or `grep`. A file the harness puts in context itself, such
 * as Claude Code's CLAUDE.md, or one a script opens, doesn't count. Skipped as [`toolCalled`](/configuration/reference/tasks/instruments/toolCalled) is. A
 * metric needs a `score` of its own.
 *
 * **Value:** `Record<string, boolean>`
 *
 * ```ts
 * export default declareMeasurement({
 *   instrument: "fileRead",
 *   config: { paths: ["AGENTS.md"] },
 *   metrics: { readAgentsMd: { score: (v) => v["AGENTS.md"], stat: "rate" } },
 * });
 * ```
 */
/**
 * @docs
 * @name paths
 * @type {string[]}
 * @description
 * Paths or globs, relative to `workdir` or absolute.
 */
export type FileReadConfig = { paths: string[] };

export type FileReadValue = Record<string, boolean>;
