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

import type { LoadedModule, ModuleLoader } from "./ModuleLoader";

/** What loading a path gives: its exports, or the error it rejects with. */
export type FakeModule = LoadedModule | Error;

const normalise = (path: string) =>
  "/" + path.split("/").filter((part) => part !== "" && part !== ".").join("/");

/**
 * A ModuleLoader that imports nothing: each path gives the exports a test wrote for it, and a path
 * with none rejects. Every path asked for is recorded in `loaded`.
 */
export class FakeModuleLoader implements ModuleLoader {
  /** Every path `load` was given, in order, whether it has a module or not. */
  readonly loaded: string[] = [];
  private readonly modules = new Map<string, FakeModule>();

  /** `initial` maps each absolute path to its exports, or to the error loading it rejects with. */
  constructor(initial: Record<string, FakeModule> = {}) {
    for (const [path, module] of Object.entries(initial)) this.set(path, module);
  }

  /** Sets what loading `path` gives, replacing any. Returns this, to chain. */
  set(path: string, module: FakeModule): this {
    this.modules.set(normalise(path), module);
    return this;
  }

  /** Forgets `path`: loading it rejects again. */
  remove(path: string): void {
    this.modules.delete(normalise(path));
  }

  async load(path: string): Promise<LoadedModule> {
    this.loaded.push(path);
    const module = this.modules.get(normalise(path));
    if (module === undefined) throw new Error(`Cannot find module '${path}'`);
    if (module instanceof Error) throw module;
    return module;
  }
}
