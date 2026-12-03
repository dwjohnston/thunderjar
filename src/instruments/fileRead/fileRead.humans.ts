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
 * 🙋‍♂️ This needs further testing.
 * 
 * Relies on the harness's [collectToolCall](/configuration/reference/harness-models#collecttoolcalls). 
 * If a file matching the path is either read via a shell command, or by a 'read' tool, it shows as read here. 
 *
 * **Value:** `Record<string, boolean>`
 *
 * ```ts
 * // .thunderjar/parameters/tasks/is-prime/measurements/readDocs.ts
 * export default declareMeasurement({
 *   instrument: "fileRead",
 *   config: { paths: ["AGENTS.md", "docs/*.md", "docs/setup.md"] },
 *   metrics: {
 *     readAgentsMd: { score: (v) => v["AGENTS.md"], stat: "rate" },
 *     readAnyDoc: { score: (v) => v["docs/*.md"], stat: "rate" },
 *     readSpecificDoc: { score: (v) => v["docs/setup.md"], stat: "rate" },
 *   },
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
