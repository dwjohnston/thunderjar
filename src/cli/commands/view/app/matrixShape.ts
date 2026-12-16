/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

// An execution's matrix in shorthand, e.g. `2 code states × 3 prompts × 10`: only the axes that
// have more than one value, then the iterations.

import { type Axis, AXES } from "../../../../config/permutations.ts";
import type { ExecutionRecord } from "../../../../store/runDataStore.ts";
import { plural } from "../../../format.ts";
import { AXIS_LABELS, DISPLAY_AXES } from "./taskParts.tsx";

/** What one of each axis is called in the shorthand. */
const NOUNS: Record<Axis, string> = {
  baseImage: "image",
  codeState: "code state",
  promptSet: "prompt set",
  initialPrompt: "prompt",
  harnessModel: "model",
};

/** A part of the shorthand: an axis with more than one value, or the permutations if the axes weren't recorded. */
export type MatrixPart = { axis?: Axis; count: number; label: string };

export type MatrixShape = {
  /** The axes with more than one value, in display order. */
  varying: MatrixPart[];
  iterations: number;
  /** Every axis's size, then the iterations and container runs, a line each. */
  title: string;
};

/** `matrix` in shorthand. */
export function matrixShape({ shape, permutations, iterations }: ExecutionRecord["matrix"]): MatrixShape {
  const runs = `${plural(iterations, "iteration")} · ${plural(permutations * iterations, "container run")}`;
  if (shape.length !== AXES.length) {
    return {
      varying: [{ count: permutations, label: plural(permutations, "permutation") }],
      iterations,
      title: `${plural(permutations, "permutation")}\n${runs}`,
    };
  }
  const size = (axis: Axis) => shape[AXES.indexOf(axis)] ?? 1;
  return {
    varying: DISPLAY_AXES.filter((axis) => size(axis) > 1).map((axis) => ({ axis, count: size(axis), label: plural(size(axis), NOUNS[axis]) })),
    iterations,
    title: [...DISPLAY_AXES.map((axis) => `${AXIS_LABELS[axis]}: ${size(axis)}`), runs].join("\n"),
  };
}
