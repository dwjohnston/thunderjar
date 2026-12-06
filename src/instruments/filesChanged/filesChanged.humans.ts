/**
 * Maintained by humans: the `filesChanged` instrument's config, value and docs. Don't change this
 * file; change the instrument, which must match it.
 */
import type { FileChanges } from "../../export/declarations.ts";

/**
 * @docs
 * @kind preset
 * @name filesChanged
 * @section declareMeasurement
 * @description
 * Everything changed since the container start, committed or not. Untracked files count as added; git-ignored ones are left
 * out. A rename is a deletion plus an addition. Fails in a workspace that isn't a git repository.
 *
 * **Value:** `{ added: string[]; modified: string[]; deleted: string[] }`
 *
 * ```ts
 * export default declareMeasurement({
 *   instrument: "filesChanged",
 *   config: { glob: "src/**" },
 *   metrics: {
 *     filesAdded: { score: (v) => v.added.length, stat: "mean" },
 *     fooChanged: { score: (v) => v.modified.includes("src/foo.ts"), stat: "rate" },
 *   },
 * });
 * ```
 */
/**
 * @docs
 * @name glob
 * @type {string}
 * @default every path
 * @description
 * Only report paths matching this.
 */
export type FilesChangedConfig = { glob?: string };

export type FilesChangedValue = FileChanges;
