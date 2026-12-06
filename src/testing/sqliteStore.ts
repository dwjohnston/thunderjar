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

// The real SQLite run data store for a test, built as src/main.ts builds it: on the real
// filesystem, adding up an execution's runs as the CLI does.
import { runTotals } from "../domain/runFacts.ts";
import { createFsService } from "../services/Fs/Fs.ts";
import { type RunDataStore, sqliteStore as realSqliteStore } from "../services/RunDataStore/RunDataStore.ts";

/** The SQLite store in the file at `path`. */
export const sqliteStore = (path: string): RunDataStore => realSqliteStore({ fs: createFsService() }, path, { totalsOf: runTotals });
