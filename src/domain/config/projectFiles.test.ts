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
import { FakeFs } from "../../services/Fs/FakeFs.ts";
import { ConfigError } from "./problems.ts";
import { existsIn, findThunderjarRoot, foldersIn, tsFilesIn } from "./projectFiles.ts";

describe(findThunderjarRoot, () => {
  const fs = new FakeFs({ "/home/ana/shop/.thunderjar/test-cases/example.ts": "", "/home/ana/notes/todo.txt": "" });

  test("finds .thunderjar/ in the folder it starts from", async () => {
    expect(await findThunderjarRoot({ fs }, "/home/ana/shop")).toBe("/home/ana/shop/.thunderjar");
  });

  test("finds .thunderjar/ in a folder above it, whatever slashes the start ends in", async () => {
    expect(await findThunderjarRoot({ fs }, "/home/ana/shop/.thunderjar/test-cases/")).toBe("/home/ana/shop/.thunderjar");
    expect(await findThunderjarRoot({ fs }, "/home/ana/shop/src/deep")).toBe("/home/ana/shop/.thunderjar");
  });

  test("finds one at the top of the filesystem", async () => {
    expect(await findThunderjarRoot({ fs: new FakeFs({ "/.thunderjar/thunderjar.config.ts": "" }) }, "/home/ana")).toBe("/.thunderjar");
  });

  test("a file named .thunderjar is not the folder", async () => {
    await expect(findThunderjarRoot({ fs: new FakeFs({ "/home/ana/.thunderjar": "" }) }, "/home/ana")).rejects.toBeInstanceOf(ConfigError);
  });

  test("fails when no folder up to / has one", async () => {
    const promise = findThunderjarRoot({ fs }, "/home/ana/notes");

    await expect(promise).rejects.toBeInstanceOf(ConfigError);
    await expect(promise).rejects.toThrow("No .thunderjar/ folder in /home/ana/notes or any folder above it. Run `thunderjar init` first.");
  });
});

describe(existsIn, () => {
  const fs = new FakeFs({ "/p/.thunderjar/parameters/tasks/sort/notes.md": "" });

  test("a path ending in / is a folder, any other a file", async () => {
    expect(await existsIn({ fs }, "/p/.thunderjar", "parameters/tasks/sort/")).toBe(true);
    expect(await existsIn({ fs }, "/p/.thunderjar", "parameters/tasks/sort")).toBe(false);
    expect(await existsIn({ fs }, "/p/.thunderjar", "parameters/tasks/sort/notes.md")).toBe(true);
    expect(await existsIn({ fs }, "/p/.thunderjar", "parameters/tasks/sort/notes.md/")).toBe(false);
    expect(await existsIn({ fs }, "/p/.thunderjar", "parameters/tasks/missing/")).toBe(false);
  });
});

describe(foldersIn, () => {
  test("lists the folders directly in a folder, sorted, leaving out files and deeper folders", async () => {
    const fs = new FakeFs({
      "/p/.thunderjar/parameters/promptSets/terse/index.ts": "",
      "/p/.thunderjar/parameters/promptSets/chatty/files/AGENTS.md": "",
      "/p/.thunderjar/parameters/promptSets/README.md": "",
    });
    await fs.mkdir("/p/.thunderjar/parameters/promptSets/empty");

    expect(await foldersIn({ fs }, "/p/.thunderjar", "parameters/promptSets")).toEqual(["chatty", "empty", "terse"]);
  });

  test("a folder that doesn't exist has none", async () => {
    expect(await foldersIn({ fs: new FakeFs() }, "/p/.thunderjar", "parameters/promptSets")).toEqual([]);
  });
});

describe(tsFilesIn, () => {
  test("lists the .ts files directly in a folder, without .ts, sorted by file name", async () => {
    const fs = new FakeFs({
      "/p/.thunderjar/test-cases/zebra.ts": "",
      "/p/.thunderjar/test-cases/apple.ts": "",
      "/p/.thunderjar/test-cases/apple.test.ts": "",
      "/p/.thunderjar/test-cases/notes.md": "",
      "/p/.thunderjar/test-cases/shared/helper.ts": "",
    });

    expect(await tsFilesIn({ fs }, "/p/.thunderjar", "test-cases")).toEqual(["apple.test", "apple", "zebra"]);
  });

  test("a folder that doesn't exist has none", async () => {
    expect(await tsFilesIn({ fs: new FakeFs() }, "/p/.thunderjar", "test-cases")).toEqual([]);
  });
});
