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

import { $ } from "bun";
import { afterAll, describe, expect, test } from "bun:test";
import { createModuleLoaderService } from "./ModuleLoader";

describe(createModuleLoaderService, () => {
  const loader = createModuleLoaderService();
  const dir = $`mktemp -d`.text().then((out) => out.trim());
  afterAll(async () => void (await $`rm -rf ${await dir}`.quiet()));

  test("It gives a module file's exports, default and named", async () => {
    const path = `${await dir}/recipe.ts`;
    await Bun.write(path, `export default { name: "soup" };\nexport const servings: number = 4;\n`);

    const module = await loader.load(path);

    expect(module.default).toEqual({ name: "soup" });
    expect(module.servings).toBe(4);
  });

  test("Loading a missing file rejects", async () => {
    await expect(loader.load(`${await dir}/missing.ts`)).rejects.toThrow();
  });

  test("Loading a file that throws rejects with what it threw", async () => {
    const path = `${await dir}/burnt.ts`;
    await Bun.write(path, `throw new Error("the soup burnt");\n`);

    await expect(loader.load(path)).rejects.toThrow("the soup burnt");
  });
});
