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
import { FakeModuleLoader } from "./FakeModuleLoader";

describe(FakeModuleLoader, () => {
  test("It gives each path the exports it was built with, the same object each time", async () => {
    const recipe = { default: { name: "soup" }, servings: 4 };
    const loader = new FakeModuleLoader({ "/recipes/soup.ts": recipe });

    expect(await loader.load("/recipes/soup.ts")).toBe(recipe);
    expect(await loader.load("/recipes/soup.ts")).toBe(recipe);
  });

  test("Loading a path with no module rejects, naming it", async () => {
    await expect(new FakeModuleLoader().load("/recipes/stew.ts")).rejects.toThrow("Cannot find module '/recipes/stew.ts'");
  });

  test("A path set to an error rejects with it", async () => {
    const loader = new FakeModuleLoader({ "/recipes/burnt.ts": new Error("the soup burnt") });

    await expect(loader.load("/recipes/burnt.ts")).rejects.toThrow("the soup burnt");
  });

  test("set replaces a path's module, and remove forgets it", async () => {
    const loader = new FakeModuleLoader({ "/recipes/soup.ts": { default: "leek" } });

    loader.set("/recipes/soup.ts", { default: "tomato" }).set("/recipes/stew.ts", { default: "beef" });
    loader.remove("/recipes/stew.ts");

    expect((await loader.load("/recipes/soup.ts")).default).toBe("tomato");
    await expect(loader.load("/recipes/stew.ts")).rejects.toThrow();
  });

  test("Paths are normalised: double slashes and ./", async () => {
    const loader = new FakeModuleLoader({ "/recipes//./soup.ts": { default: "leek" } });

    expect((await loader.load("/recipes/soup.ts")).default).toBe("leek");
  });

  test("It records every path asked for, in order, found or not", async () => {
    const loader = new FakeModuleLoader({ "/a.ts": {} });

    await loader.load("/a.ts");
    await loader.load("/b.ts").catch(() => undefined);

    expect(loader.loaded).toEqual(["/a.ts", "/b.ts"]);
  });
});
