/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Session Id: session_01LCLeLhW7p3Zf3iMZbeL7t9
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

import { describe, expect, test } from "bun:test";
import { declareCodeState, declarePromptSet } from "../../export/declarations.ts";
import { FakeFs } from "../../services/Fs/FakeFs.ts";
import { FakeModuleLoader } from "../../services/ModuleLoader/FakeModuleLoader.ts";
import { loadDeclaration } from "./declarationFile.ts";
import type { Problem } from "./problems.ts";

const ROOT = "/p/.thunderjar";
const FILE = "parameters/promptSets/tidy/index.ts";

/** Loads FILE as a prompt set, from a project where the file exists, if `onDisk`, and exports `module`, if any. */
async function load(module: Record<string, unknown> | Error | undefined, onDisk = true) {
  const fs = new FakeFs(onDisk ? { [`${ROOT}/${FILE}`]: "" } : {});
  const moduleLoader = new FakeModuleLoader(module === undefined ? {} : { [`${ROOT}/${FILE}`]: module });
  const problems: Problem[] = [];
  const declaration = await loadDeclaration({ fs, moduleLoader }, ROOT, FILE, "declarePromptSet", problems);
  return { declaration, problems, moduleLoader };
}

describe(loadDeclaration, () => {
  test("gives the file's default export, when its declareX made it", async () => {
    const tidy = declarePromptSet({ applyParameter: () => "RUN echo tidy" });

    expect(await load({ default: tidy })).toMatchObject({ declaration: tidy, problems: [] });
  });

  test("a missing file is a problem, and nothing is imported", async () => {
    const { declaration, problems, moduleLoader } = await load(undefined, false);

    expect(declaration).toBeUndefined();
    expect(problems).toEqual([{ file: FILE, message: "is missing. Export `declarePromptSet(...)` from it as the default." }]);
    expect(moduleLoader.loaded).toEqual([]);
  });

  test("a file that throws as it loads is a problem, with what it threw", async () => {
    const { declaration, problems } = await load(new Error("Unexpected token"));

    expect(declaration).toBeUndefined();
    expect(problems).toEqual([{ file: FILE, message: "could not be loaded: Unexpected token" }]);
  });

  test("a file with no default export is a problem", async () => {
    expect((await load({ tidy: declarePromptSet({}) })).problems).toEqual([
      { file: FILE, message: "has no default export. Export `declarePromptSet(...)` as the default." },
    ]);
  });

  test("a default export no declareX made is a problem", async () => {
    expect((await load({ default: { applyParameter: () => "RUN echo tidy" } })).problems).toEqual([
      { file: FILE, message: "default export is not wrapped in declarePromptSet(...)." },
    ]);
  });

  test("a default export another declareX made is a problem, naming it", async () => {
    expect((await load({ default: declareCodeState({}) })).problems).toEqual([
      { file: FILE, message: "default export is wrapped in declareCodeState, expected declarePromptSet." },
    ]);
  });
});
