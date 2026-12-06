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

// `thunderjar view`, with a store, a server and a Ctrl+C that are all fakes: a test asks the
// server it started directly.
import { describe, expect, test } from "bun:test";
import { ConfigError } from "../../domain/config/problems.ts";
import { containerRunId } from "../../domain/containerRunId.ts";
import { runTotals } from "../../domain/runFacts.ts";
import type { ExecutionPage } from "../../domain/viewData.ts";
import { declareConfig, postgresStore } from "../../export/declarations.ts";
import { FakeDisplayer } from "../../services/Displayer/FakeDisplayer.ts";
import { FakeEnv } from "../../services/Env/FakeEnv.ts";
import { FakeHttpServer } from "../../services/HttpServer/FakeHttpServer.ts";
import { FakeInterrupts } from "../../services/Interrupts/FakeInterrupts.ts";
import { FakeRunDataStore } from "../../services/RunDataStore/FakeRunDataStore.ts";
import { type ContainerRunRecord, type ExecutionRecord, RunDataStoreError } from "../../services/RunDataStore/RunDataStore.ts";
import { fakeProject, smallProject } from "../../testing/fakeProject.ts";
import { view, viewApi } from "./view.ts";

const execution = (executionId: string, testCase: string, task: string, rest: Partial<ExecutionRecord> = {}): ExecutionRecord => ({
  executionId,
  testCase,
  task,
  startedAt: "2026-10-01T10:12:04.517Z",
  status: "complete",
  matrix: { shape: [1, 1, 1, 2, 1], permutations: 2, iterations: 2 },
  ...rest,
});

/** Newest last: ULIDs sort by time. */
const BAKED = execution("01KA0000000000000000000001", "bake-off", "bake-bread");
const RUNNING = execution("01KA0000000000000000000002", "example", "bake-bread", { status: "running" });
const WASHED = execution("01KA0000000000000000000003", "wash-up", "wash-dishes", { status: "failed" });

const parameter = { name: "x", parameterHash: "h" };

/** A container run of BAKED that ended cleanly, and reported `tokens` input tokens costing `costUsd`, if given. */
const run = (permutation: number, iteration: number, rest: Partial<ContainerRunRecord> = {}): ContainerRunRecord => ({
  executionId: BAKED.executionId,
  testCase: BAKED.testCase,
  task: BAKED.task,
  permutation,
  permutationHash: String(permutation).repeat(64),
  iteration,
  postrunImage: `thunderjar-postrun:${BAKED.executionId}-${permutation}-${iteration}`,
  ranAt: "2026-10-01T10:20:00.000Z",
  parameters: { baseImage: parameter, codeState: parameter, promptSet: parameter, harnessModel: { name: `oven-${permutation}`, parameterHash: "h" }, initialPrompt: parameter },
  harnessModel: { harness: "oven", version: "1.0.0", modelId: "m" },
  execution: { startedAt: 0, finishedAt: 1000, exitCode: 0 },
  harnessResult: "{}",
  result: { loaf: { instrument: "grep", contentHash: "c", measuredAt: "2026-10-01T10:21:00.000Z", outcome: { outcome: "measured", data: true } } },
  ...rest,
});

const withTokens: Partial<ContainerRunRecord> = {
  tokenCosts: { outcome: "collected", models: [{ model: "m", inputTokens: 9000, outputTokens: 300, cacheCreationTokens: 0, cacheReadTokens: 0, costUsd: 0.045, costBasis: "list" }] },
};

/** A store of three executions; BAKED's four container runs, one that exited 3, one with tokens. */
function store(): FakeRunDataStore {
  const made = new FakeRunDataStore({
    executions: [BAKED, RUNNING, WASHED],
    containerRuns: [run(2, 2, { execution: { startedAt: 0, finishedAt: 1000, exitCode: 3 }, harnessResult: null }), run(1, 1, withTokens), run(2, 1), run(1, 2)],
  });
  made.totalsOf = runTotals;
  return made;
}

/** GETs `path` from the API over `runDataStore`. */
const get = (runDataStore: FakeRunDataStore, path: string) => viewApi({ runDataStore })(new Request(`http://localhost${path}`));

describe(viewApi, () => {
  test("/api/executions: every execution, newest first", async () => {
    const { items, total } = (await (await get(store(), "/api/executions")).json()) as { items: ExecutionRecord[]; total: number };

    expect(total).toBe(3);
    expect(items.map(({ executionId, testCase }) => [executionId, testCase])).toEqual([
      [WASHED.executionId, "wash-up"],
      [RUNNING.executionId, "example"],
      [BAKED.executionId, "bake-off"],
    ]);
  });

  test("/api/executions: each with how many of its container runs ended cleanly, and their tokens and cost, over the runs that reported them", async () => {
    const { items } = (await (await get(store(), "/api/executions")).json()) as { items: { totals: unknown }[] };

    expect(items.map(({ totals }) => totals)).toEqual([
      { runs: 0, clean: 0, withTokens: 0, withCost: 0 },
      { runs: 0, clean: 0, withTokens: 0, withCost: 0 },
      { runs: 4, clean: 3, tokens: 9300, withTokens: 1, costUsd: 0.045, withCost: 1 },
    ]);
  });

  test("/api/executions?offset&limit: one page of them, and how many there are in all", async () => {
    const page = (await (await get(store(), "/api/executions?offset=1&limit=1")).json()) as { items: ExecutionRecord[]; total: number };

    expect(page.items.map(({ executionId }) => executionId)).toEqual([RUNNING.executionId]);
    expect(page.total).toBe(3);
  });

  test("/api/executions?task: only that task's executions", async () => {
    const page = (await (await get(store(), "/api/executions?task=bake-bread")).json()) as { items: ExecutionRecord[]; total: number };

    expect(page.items.map(({ task }) => task)).toEqual(["bake-bread", "bake-bread"]);
    expect(page.total).toBe(2);
  });

  test("/api/tasks: each task and how many executions ran it, most first", async () => {
    expect(await (await get(store(), "/api/tasks")).json()).toEqual([
      { task: "bake-bread", executions: 2 },
      { task: "wash-dishes", executions: 1 },
    ]);
  });

  test("/api/tasks/:task: the task's description, as the store has it from its last scoring; none for a task without one", async () => {
    const scored = store();
    await scored.recordScores({ task: "bake-bread", description: "Bake a loaf, with a crust.", measurements: [], metrics: [], runs: [] });

    expect(await (await get(scored, "/api/tasks/bake-bread")).json()).toEqual({ task: "bake-bread", description: "Bake a loaf, with a crust." });
    expect(await (await get(scored, "/api/tasks/no-such-task")).json()).toEqual({ task: "no-such-task" });
  });

  test("/api/executions/:id: the execution's summary, as show --json prints it, and its container runs by permutation then iteration", async () => {
    const body = (await (await get(store(), `/api/executions/${BAKED.executionId}`)).json()) as ExecutionPage;

    expect(body.summary.execution).toMatchObject({ testCase: "bake-off", status: "complete" });
    expect(body.summary.permutations.map(({ permutation, iterations }) => [permutation, iterations])).toEqual([[1, 2], [2, 2]]);
    expect(body.summary.varyingAxes).toEqual(["harnessModel"]);
    expect(body.containerRuns.map(({ permutation, iteration }) => `${permutation}-${iteration}`)).toEqual(["1-1", "1-2", "2-1", "2-2"]);
  });

  test("/api/executions/:id?metricsHash: its metrics of that group of the task's runs, rather than the newest", async () => {
    const scored = store();
    const scoring = (of: ContainerRunRecord, metricsHash: string) => ({
      task: "bake-bread",
      measurements: [],
      metrics: [{ task: "bake-bread", measurement: "loaf", metric: metricsHash, metricHash: metricsHash, measurementHash: "c", stat: "rate", scoreSource: "" }],
      runs: [{ containerRunId: containerRunId(of), pass: 1, metricsHash, scoredAt: "2026-10-02T00:00:00.000Z", values: [{ measurement: "loaf", metric: metricsHash, metricHash: metricsHash, outcome: "scored" as const, value: 1 }] }],
    });
    await scored.recordScores(scoring(run(1, 1), "risen"));
    await scored.recordScores(scoring(run(2, 1), "crusty"));
    const summaryOf = async (query: string) => ((await (await get(scored, `/api/executions/${BAKED.executionId}${query}`)).json()) as ExecutionPage).summary;

    expect((await summaryOf("?metricsHash=risen")).metricsHash).toBe("risen");
    expect((await summaryOf("?metricsHash=crusty")).measurements).toEqual([{ name: "loaf", metrics: [{ name: "crusty", stat: "rate", kind: "boolean" }] }]);
  });

  test("/api/executions/:id carries each run's purge, in its record and its permutation's summary", async () => {
    const purged = store();
    const purge = { purgedAt: "2026-11-19T09:00:00.000Z", from: "imageStore", reason: "held leaked keys" } as const;
    await purged.markPostrunsPurged(BAKED.executionId, purge, [{ permutation: 2, iteration: 1 }]);

    const body = (await (await get(purged, `/api/executions/${BAKED.executionId}`)).json()) as ExecutionPage;

    expect(body.containerRuns.map(({ postrunPurge }) => postrunPurge)).toEqual([undefined, undefined, purge, undefined]);
    expect(body.summary.permutations.map(({ purged }) => purged)).toEqual([[], [{ run: "2-1", ...purge }]]);
  });

  test("/api/executions/:id of an execution not recorded is a 404", async () => {
    const res = await get(store(), "/api/executions/nope");

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "No execution nope recorded." });
  });

  test("an unknown path is a 404: JSON under /api, text elsewhere", async () => {
    const unknown = await get(store(), "/api/nope");
    const deeper = await get(store(), "/api/tasks/a/b");
    const elsewhere = await get(store(), "/nope");

    expect([unknown.status, deeper.status, elsewhere.status]).toEqual([404, 404, 404]);
    expect(await unknown.json()).toEqual({ error: "Not found." });
    expect(await elsewhere.text()).toBe("Not found.");
  });

  test("an empty store has no executions", async () => {
    expect(await (await get(new FakeRunDataStore(), "/api/executions")).json()).toEqual({ items: [], total: 0 });
  });

  test("a store that can't be read is a 500, naming it", async () => {
    const broken = store();
    broken.failure = new RunDataStoreError("/data/runs.sqlite", "file is not a database");

    const res = await get(broken, "/api/executions");

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Can't read /data/runs.sqlite: file is not a database" });
  });
});

/** Everything `view` takes, as fakes, in a project with the config `config`, or the small project's. */
function fakes(project = fakeProject(smallProject()), variables: Record<string, string> = {}) {
  return {
    ...project,
    env: FakeEnv({ cwd: project.dir, variables }),
    runDataStore: store(),
    runDataStoreLocation: async () => `${project.dir}/.thunderjar/.data/runs.sqlite`,
    httpServer: new FakeHttpServer(),
    interrupts: new FakeInterrupts(),
    displayer: new FakeDisplayer(),
  };
}

const page = new Response("<div id=root></div>", { headers: { "content-type": "text/html" } });

/** Lets `view` get as far as waiting for Ctrl+C. */
const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

describe(view, () => {
  test("serves the project's store on the port, and says where", async () => {
    const deps = fakes();
    const done = view({ port: 4300, page }, deps);
    await settle();

    expect(deps.displayer.printed).toEqual(["Viewing /project/.thunderjar/.data/runs.sqlite", "Open http://localhost:4300/"]);
    const [server] = deps.httpServer.listening;
    expect(await (await server!.request("/")).text()).toBe("<div id=root></div>");
    expect(await (await server!.request("/view-config.json")).json()).toEqual({ source: "api" });
    expect(((await (await server!.request("/api/executions")).json()) as { total: number }).total).toBe(3);

    deps.interrupts.press();
    await done;
  });

  test("runs until Ctrl+C, then stops the server and its listening: exit code 130, or 143 for SIGTERM", async () => {
    const deps = fakes();
    const done = view({ port: 0, page }, deps);
    await settle();

    expect(deps.httpServer.listening).toHaveLength(1);
    expect(deps.interrupts.listening).toBe(true);
    deps.interrupts.press();

    expect(await done).toBe(130);
    expect(deps.httpServer.listening).toHaveLength(0);
    expect(deps.interrupts.listening).toBe(false);

    const terminated = fakes();
    const ended = view({ port: 0, page }, terminated);
    await settle();
    terminated.interrupts.terminate();
    expect(await ended).toBe(143);
  });

  test("with dev, the server rebuilds the page as its files change", async () => {
    const deps = fakes();
    const done = view({ port: 0, page, dev: true }, deps);
    await settle();

    expect(deps.httpServer.servers[0]!.options.dev).toBe(true);
    deps.interrupts.press();
    await done;
  });

  test("outside a project, without a data dir, it's an error: there's no config to find the store by", async () => {
    const deps = { ...fakes(), env: FakeEnv({ cwd: "/home/ana/notes" }) };

    expect(view({ port: 0, page }, deps)).rejects.toThrow(new ConfigError("No .thunderjar/ folder in /home/ana/notes or any folder above it. Run `thunderjar init` first."));
    expect(deps.httpServer.servers).toEqual([]);
  });

  test("with a data dir, it needs no project", async () => {
    const deps = { ...fakes(), env: FakeEnv({ cwd: "/home/ana/notes" }), runDataStoreLocation: async () => "/data/runs.sqlite" };
    const done = view({ port: 0, page, dataDir: "/data" }, deps);
    await settle();

    expect(deps.displayer.printed[0]).toBe("Viewing /data/runs.sqlite");
    deps.interrupts.press();
    await done;
  });

  describe("with supabase", () => {
    const postgres = () => fakeProject({ ...smallProject(), config: declareConfig({ imageStore: null, runDataStore: postgresStore({ urlEnv: "SHOP_DB_URL", schema: "shop" }) }) });
    const keys = { SUPABASE_URL: "https://project.supabase.co", SUPABASE_ANON_KEY: "anon" };

    test("serves only the page, and tells it to read the store's viewer schema from Supabase", async () => {
      const deps = fakes(postgres(), keys);
      const done = view({ port: 4300, page, supabase: true }, deps);
      await settle();

      expect(deps.displayer.printed).toEqual(["Viewing the shop_viewer schema at https://project.supabase.co", "Open http://localhost:4300/"]);
      const [server] = deps.httpServer.listening;
      expect(await (await server!.request("/view-config.json")).json()).toEqual({ source: "supabase", url: "https://project.supabase.co", anonKey: "anon", schema: "shop_viewer" });
      expect(await (await server!.request("/")).text()).toBe("<div id=root></div>");
      expect((await server!.request("/api/executions")).status).toBe(404);

      deps.interrupts.press();
      await done;
    });

    test("without SUPABASE_URL or SUPABASE_ANON_KEY it's an error", async () => {
      expect(view({ port: 0, page, supabase: true }, fakes(postgres(), { SUPABASE_URL: "https://project.supabase.co" }))).rejects.toThrow(/^view --supabase needs SUPABASE_URL and SUPABASE_ANON_KEY/);
    });

    test("with a SQLite store it's an error: there's no viewer schema", async () => {
      expect(view({ port: 0, page, supabase: true }, fakes(undefined, keys))).rejects.toThrow("view --supabase reads a postgresStore's viewer schema, but the run data store is a SQLite file.");
    });
  });
});
