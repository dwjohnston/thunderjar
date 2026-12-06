#!/usr/bin/env bun
import type { Manifest } from "./features/run/types.ts";
import { harnessArg, isHook, runHookCommand } from "./cli/commands/capture/hook.ts";

// A capture hook runs twice a turn, so it skips loading the rest of the CLI: see commands/capture/hook.ts.
const [command, hook, ...rest] = process.argv.slice(2);
if (command === "capture" && isHook(hook)) {
  // Only the services a hook uses, so nothing else is loaded.
  const [{ createClockService }, { createEnvService }, { createFsService }, { createIoService }, { createProcessService }, { createRandomService }] = await Promise.all([
    import("./services/Clock/Clock.ts"),
    import("./services/Env/Env.ts"),
    import("./services/Fs/Fs.ts"),
    import("./services/Io/Io.ts"),
    import("./services/Process/Process.ts"),
    import("./services/Random/Random.ts"),
  ]);
  const clock = createClockService();
  await runHookCommand(hook, harnessArg(rest), {
    clock,
    env: createEnvService(),
    fs: createFsService(),
    io: createIoService(),
    process: createProcessService(),
    random: createRandomService(clock),
  });
} else {
  const [{ createProgram }, { createClockService }, { createEnvService }, { createIoService }, { createDockerService }, { findThunderjarRoot }, { ConfigError }, { loadProjectConfig }, { dataDirFromArgs }, { lazyRunDataStore }, { openRunDataStore, RunDataStoreUrlUnsetError }, { resolvePath }, { createRandomService }, { createFsService }, { createApplicationStateService }, { createDisplayerService }, { renderRun, fitTo }, { painter }, { createInterrupts }, { createProcessService }, { createHttpService }, { createModuleLoaderService }, { createHttpServerService }] =
    await Promise.all([
      import("./cli/program.ts"),
      import("./services/Clock/Clock.ts"),
      import("./services/Env/Env.ts"),
      import("./services/Io/Io.ts"),
      import("./services/Docker/Docker.ts"),
      import("./domain/config/projectFiles.ts"),
      import("./domain/config/problems.ts"),
      import("./domain/config/projectConfig.ts"),
      import("./cli/dataDir.ts"),
      import("./services/RunDataStore/RunDataStore.ts"),
      import("./services/RunDataStore/openRunDataStore.ts"),
      import("./utils/paths.ts"),
      import("./services/Random/Random.ts"),
      import("./services/Fs/Fs.ts"),
      import("./services/ApplicationState/ApplicationState.ts"),
      import("./services/Displayer/Displayer.ts"),
      import("./services/Displayer/renderRun/renderRun.ts"),
      import("./services/Displayer/colour.ts"),
      import("./services/Interrupts/Interrupts.ts"),
      import("./services/Process/Process.ts"),
      import("./services/Http/Http.ts"),
      import("./services/ModuleLoader/ModuleLoader.ts"),
      import("./services/HttpServer/HttpServer.ts"),
    ]);
  /**
   * The runtime's command, from the config of the project in `cwd`. Null with no runtime, or no
   * project, or a config that doesn't load: a command that needs the config loads it itself, and
   * says what's wrong with it.
   */
  const dockerRuntimeCommand = async (cwd: string): Promise<string[] | null> => {
    try {
      return (await loadProjectConfig(project, await findThunderjarRoot(project, cwd))).runtime?.command ?? null;
    } catch (caught) {
      if (caught instanceof ConfigError) return null;
      throw caught;
    }
  };
  // Every service is built here, and only here: see src/services/HUMANS.md.
  const env = createEnvService();
  const fs = createFsService();
  const moduleLoader = createModuleLoaderService();
  /** What reading the project's config takes. */
  const project = { fs, moduleLoader };
  const clock = createClockService();
  const processes = createProcessService();
  const http = createHttpService();
  // The host's daemon never pulls an image it's asked to run: its images are built here. A runtime's pulls them from the image store.
  const dockerDeps = { env, clock, http, fs, process: processes };
  const hostDocker = createDockerService({ command: [env.variables.THUNDERJAR_DOCKER || "docker"], pull: "never" }, dockerDeps);
  const command = await dockerRuntimeCommand(env.cwd);
  const runtimeDocker = command === null ? hostDocker : createDockerService({ command, pull: "missing" }, dockerDeps);
  // The run data store every command uses, opened on its first use. --data-dir is read here, ahead of Commander, which parses it after the services are built.
  const dataDir = dataDirFromArgs(process.argv.slice(2));
  let opened: ReturnType<typeof openRunDataStore> | undefined;
  const openOnce = () =>
    (opened ??= openRunDataStore(
      { env, fs, clock },
      {
        dataDir,
        project: async () => {
          const root = await findThunderjarRoot(project, env.cwd);
          return { projectDir: resolvePath(root, ".."), runDataStore: (await loadProjectConfig(project, root)).runDataStore };
        },
        totalsOf: runTotals,
        onDeleted: (deleted) => displayer.print(`Deleted the run data store at ${deleted}: it was written by an older thunderjar, in a format this one doesn't read.`),
      },
    ).catch((caught) => {
      // Reported as a problem with the config, as a command reports any other.
      throw caught instanceof RunDataStoreUrlUnsetError ? new ConfigError(caught.message) : caught;
    }));
  const runDataStore = lazyRunDataStore(async () => (await openOnce()).store);
  const io = createIoService();
  const state = createApplicationStateService<Manifest>();
  const paint = painter(io.stdout, env.variables);
  // What a frame says of a container run's record, and the names it uses: the displayer can't import them.
  const [{ agentEnd, failureHint, knownCost, runTotals }, { showOverrides }, { RUN_SCRIPT_PATH }] = await Promise.all([
    import("./domain/runFacts.ts"),
    import("./domain/config/overrides.ts"),
    import("./domain/runScript.ts"),
  ]);
  const wording = { agentEnd, failureHint, knownCost, overrides: showOverrides, command: `sh ${RUN_SCRIPT_PATH}` };
  // TODO: logPath is worked out in program.ts's preAction hook, after this.
  const displayer = createDisplayerService({
    state,
    clock,
    stdout: io.stdout,
    stderr: io.stderr,
    logPath: undefined,
    variables: env.variables,
    // A frame that will be redrawn is cut to the terminal's width; the last one is whole.
    render: (run, now, final) => {
      const frame = renderRun(run, now, { paint, cwd: env.cwd, wording });
      return final || io.stdout.columns === undefined ? frame : fitTo(frame, io.stdout.columns);
    },
  });
  /** A whole number of at least `least` in the variable `name`, or `fallback` if it's unset or isn't one. */
  const setting = <T>(name: string, least: number, fallback: T): number | T => {
    const value = Number(env.variables[name]);
    return env.variables[name] !== undefined && Number.isInteger(value) && value >= least ? value : fallback;
  };
  // Tracing is on only with a key: spans go to Honeycomb's dataset `thunderjar`.
  const { createTracerService, createNoopTracerService, honeycombSender, randomId } = await import("./services/Tracer/Tracer.ts");
  const honeycombKey = env.variables.HONEYCOMB_API_KEY;
  const tracer = honeycombKey
    ? createTracerService({ clock, serviceName: "thunderjar", newId: randomId, send: honeycombSender(honeycombKey, env.variables.HONEYCOMB_API_ENDPOINT) })
    : createNoopTracerService();
  const runSettings = {
    concurrency: setting("THUNDERJAR_CONCURRENCY", 1, undefined),
    uploadBacklogCap: setting("THUNDERJAR_UPLOAD_BACKLOG_CAP", 0, 4),
    uploadConcurrency: setting("THUNDERJAR_UPLOAD_CONCURRENCY", 1, 2),
    cacheWarmupMs: setting("THUNDERJAR_CACHE_WARMUP_MS", 0, 5_000),
  };
  await createProgram({
    clock,
    env,
    io,
    hostDocker,
    runtimeDocker,
    runDataStore,
    runDataStoreLocation: async () => (await openOnce()).where,
    runDataStoreMigrator: (await import("./services/RunDataStoreMigrator/RunDataStoreMigrator.ts")).createRunDataStoreMigratorService(),
    random: createRandomService(clock),
    fs,
    moduleLoader,
    process: processes,
    http,
    httpServer: createHttpServerService(),
    state,
    displayer,
    tracer,
    interrupts: createInterrupts(io),
    runSettings,
  }).parseAsync();
}
