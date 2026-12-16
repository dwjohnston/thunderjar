/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

import { describe, expect, it } from "bun:test";
import { matrixShape } from "./matrixShape.ts";

// Shapes are in AXES order: base image, code state, prompt set, harness · model, initial prompt.

describe(matrixShape, () => {
  it("names only the axes with more than one value, in display order", () => {
    const shape = matrixShape({ shape: [1, 2, 1, 1, 3], permutations: 6, iterations: 10 });
    expect(shape.varying).toEqual([
      { axis: "codeState", count: 2, label: "2 code states" },
      { axis: "initialPrompt", count: 3, label: "3 prompts" },
    ]);
    expect(shape.iterations).toBe(10);
  });

  it("puts initial prompts before models, as the pages' columns do", () => {
    const shape = matrixShape({ shape: [1, 1, 1, 4, 2], permutations: 8, iterations: 5 });
    expect(shape.varying.map(({ label }) => label)).toEqual(["2 prompts", "4 models"]);
  });

  it("names nothing when every axis has one value", () => {
    expect(matrixShape({ shape: [1, 1, 1, 1, 1], permutations: 1, iterations: 5 }).varying).toEqual([]);
  });

  it("calls base images images", () => {
    expect(matrixShape({ shape: [2, 1, 1, 1, 1], permutations: 2, iterations: 1 }).varying[0]?.label).toBe("2 images");
  });

  it("gives every axis, the iterations and the container runs in its title", () => {
    expect(matrixShape({ shape: [1, 2, 1, 1, 3], permutations: 6, iterations: 10 }).title).toBe(
      "Base image: 1\nCode state: 2\nPrompt set: 1\nInitial prompt: 3\nHarness · model: 1\n10 iterations · 60 container runs",
    );
  });

  it("counts permutations when the shape wasn't recorded", () => {
    const shape = matrixShape({ shape: [], permutations: 4, iterations: 3 });
    expect(shape.varying).toEqual([{ count: 4, label: "4 permutations" }]);
    expect(shape.title).toBe("4 permutations\n3 iterations · 12 container runs");
  });
});
