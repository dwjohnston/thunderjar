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

// Importing a module file while the program runs, e.g. a project's `thunderjar.config.ts`.

/** A module's exports, by name: `default` is its default export. */
export type LoadedModule = Record<string, unknown>;

/** Imports module files, so a test can pass a FakeModuleLoader in its place. */
export interface ModuleLoader {
  /** The exports of the module file at `path`, an absolute path. Rejects if it's missing, or throws as it loads. */
  load(path: string): Promise<LoadedModule>;
}

/** Real imports: a file is evaluated once per path, however often it's loaded. Built only at an entry point. */
export function createModuleLoaderService(): ModuleLoader {
  return { load: async (path) => (await import(path)) as LoadedModule };
}
