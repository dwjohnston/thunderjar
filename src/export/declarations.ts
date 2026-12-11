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

// The `declareX()` functions that a `.thunderjar/` file's default export is wrapped in. Each
// returns what it is given, marked with its own name: the point is the type of its argument.
// The types are in src/domain/declarations.ts.
import {
  type BaseImageDeclaration,
  type CodeStateDeclaration,
  type ConfigDeclaration,
  type DeclaredMeasurement,
  type HarnessDeclaration,
  type InitialPromptDeclaration,
  type InstrumentName,
  type InstrumentTypes,
  type MetricOf,
  type PostgresStore,
  type PromptSetDeclaration,
  type Resolved,
  type SqliteStore,
  type Stat,
  type TestCaseDeclaration,
  markDeclared,
} from "../domain/declarations.ts";
import type { TaskNames } from "../domain/parameterNames.ts";

/** What a parameter's `resolve` may return: nothing, if it has none. */
type ResolvedOf = Resolved | undefined;

export function declareBaseImage<C = undefined, R extends ResolvedOf = undefined>(declaration: BaseImageDeclaration<C, R>): BaseImageDeclaration<C, R> {
  return markDeclared("declareBaseImage", declaration);
}

export function declareCodeState<C = undefined, R extends ResolvedOf = undefined>(declaration: CodeStateDeclaration<C, R>): CodeStateDeclaration<C, R> {
  return markDeclared("declareCodeState", declaration);
}

export function declarePromptSet<C = undefined, R extends ResolvedOf = undefined>(declaration: PromptSetDeclaration<C, R>): PromptSetDeclaration<C, R> {
  return markDeclared("declarePromptSet", declaration);
}

export function declareHarness<C = undefined, R extends ResolvedOf = undefined>(declaration: HarnessDeclaration<C, R>): HarnessDeclaration<C, R> {
  return markDeclared("declareHarness", declaration);
}

export function declareInitialPrompt<C = undefined, R extends ResolvedOf = undefined>(
  declaration: InitialPromptDeclaration<C, R>,
): InitialPromptDeclaration<C, R> {
  return markDeclared("declareInitialPrompt", declaration);
}

/**
 * An instrument, its config, and its metrics. A `config` that doesn't fit the instrument is a
 * type error, and so is a metric's `stat` that doesn't fit its score: its `score`'s, or else the
 * instrument's default score's.
 */
export function declareMeasurement<I extends InstrumentName, T extends Record<string, Stat>>(declaration: {
  instrument: I;
  config: InstrumentTypes[I]["config"];
  metrics: { [K in keyof T]: MetricOf<I, T[K]> };
}): DeclaredMeasurement<keyof T & string> {
  return markDeclared("declareMeasurement", declaration) as unknown as DeclaredMeasurement<keyof T & string>;
}

export function declareTestCase<T extends TaskNames>(declaration: TestCaseDeclaration<T>): TestCaseDeclaration<T> {
  return markDeclared("declareTestCase", declaration);
}

/**
 * A SQLite file: `path` is relative to the project folder, the one holding `.thunderjar/`, unless
 * absolute. A file written by an older Thunderjar, in a format this one doesn't read, is deleted
 * the first time a command uses it, saying so.
 */
export function sqliteStore(options: { path: string }): SqliteStore {
  return { kind: "sqlite", ...options };
}

/**
 * A Postgres database, shared by every machine that runs Thunderjar against it. `urlEnv` names
 * the environment variable holding its connection URL, e.g. `postgres://user:pass@host/db`, so
 * no credential is ever in the config. Its tables are in `schema`, default `thunderjar`, created and updated by
 * `thunderjar db migrate` with the URL in `adminUrlEnv`, default `THUNDERJAR_DB_URL_ADMIN`: the
 * URL in `urlEnv` needs only to select, insert and update.
 */
export function postgresStore(options: { urlEnv: string; schema?: string; adminUrlEnv?: string }): PostgresStore {
  return { kind: "postgres", ...options };
}

export function declareConfig(config: ConfigDeclaration): ConfigDeclaration {
  return markDeclared("declareConfig", config);
}
