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

// Every injected service, built once, in src/main.ts. A function declares the slice it uses,
// e.g. `Pick<Services, "fs" | "clock">`, so a test builds only those.
import type { ApplicationStateService } from "./ApplicationState/ApplicationState.ts";
import type { Clock } from "./Clock/Clock.ts";
import type { Displayer } from "./Displayer/Displayer.ts";
import type { DockerService } from "./Docker/Docker.ts";
import type { Env } from "./Env/Env.ts";
import type { Fs } from "./Fs/Fs.ts";
import type { Http } from "./Http/Http.ts";
import type { HttpServer } from "./HttpServer/HttpServer.ts";
import type { Interrupts } from "./Interrupts/Interrupts.ts";
import type { Io } from "./Io/Io.ts";
import type { ModuleLoader } from "./ModuleLoader/ModuleLoader.ts";
import type { Process } from "./Process/Process.ts";
import type { Random } from "./Random/Random.ts";
import type { RunDataStore } from "./RunDataStore/RunDataStore.ts";
import type { RunDataStoreMigrator } from "./RunDataStoreMigrator/RunDataStoreMigrator.ts";
import type { Tracer } from "./Tracer/Tracer.ts";

/** Settings for `run`, read from the environment variables. */
export type RunSettings = {
  /** The most containers running at once: THUNDERJAR_CONCURRENCY. Unset, the runtime's, or 1. */
  concurrency?: number;
  /** New runs wait while more committed images than this are still waiting to upload. */
  uploadBacklogCap: number;
  /** How many committed images upload at once. */
  uploadConcurrency: number;
  /** How long the first iteration of a permutation gets to write the prompt cache before the rest start. */
  cacheWarmupMs: number;
};

/** `Manifest` is what `state` holds as its manifest: `run`'s. */
export type Services<Manifest = unknown> = {
  clock: Clock;
  env: Env;
  io: Io;
  /** Docker on the machine Thunderjar runs on: registry logins, its own images, `doctor`'s probe. */
  hostDocker: DockerService;
  /** Docker where containers run: the runtime the project's config gives, or else `hostDocker` itself. */
  runtimeDocker: DockerService;
  /** The run data store: SQLite in `--data-dir` if given, or else the config's `runDataStore`. Opened on first use. */
  runDataStore: RunDataStore;
  /** Where `runDataStore` is: a file's path, or a description of a database. Opens it. */
  runDataStoreLocation: () => Promise<string>;
  /** Creates and updates a Postgres run data store's tables, with an admin URL: `db migrate`. */
  runDataStoreMigrator: RunDataStoreMigrator;
  random: Random;
  fs: Fs;
  /** Imports a project's declaration files. */
  moduleLoader: ModuleLoader;
  /** Commands that aren't Docker, e.g. git. */
  process: Process;
  /** Outbound HTTP requests. */
  http: Http;
  /** Serving HTTP on this machine: `view`'s page and its API. */
  httpServer: HttpServer;
  /** The run state `run` writes to and `displayer` shows. */
  state: ApplicationStateService<Manifest>;
  displayer: Displayer;
  /** Sends spans to Honeycomb when HONEYCOMB_API_KEY is set, and nothing otherwise. */
  tracer: Tracer;
  /** Ctrl+C as an abort signal. */
  interrupts: Interrupts;
  runSettings: RunSettings;
};
