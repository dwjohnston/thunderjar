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

import type { ModuleLoader } from "./ModuleLoader";
import { FakeModuleLoader } from "./FakeModuleLoader";
import { describe, expect, it } from "bun:test";

async function greetingFrom(moduleLoader: ModuleLoader, path: string): Promise<string> {
  const module = await moduleLoader.load(path);
  return `${module.default} world`;
}

describe(greetingFrom, () => {
  it("reads the greeting the module exports", async () => {
    const moduleLoader = new FakeModuleLoader({ "/greeting.ts": { default: "hello" } });

    expect(await greetingFrom(moduleLoader, "/greeting.ts")).toBe("hello world");
  });
});
