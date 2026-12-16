// `thunderjar view`: a server over the run data store. It only reads the store, so it runs on
// 0203's checked-in store unchanged. Most tests start the server in this process, on a free
// port; one starts it through the CLI, as a user would. Run it by hand with
// `bun run fixture 0203 view`.
import { afterEach, describe, expect, test } from "bun:test";
import { sqliteStore, storeFileIn } from "../../../store/runDataStore.ts";
import { scenario } from "../../../testing/scenario.ts";
import { $ } from "bun";
import { copyScenarioProject, TMP_DIR, thunderjar } from "../../../testing/cli.ts";
import { type ExecutionPage, projectsList, startViewServer, type ViewProjects, viewsAllProjects } from "./view.ts";
import type { TaskRuns } from "./app/taskRuns.ts";

const STORE = () => `${scenario("0203")}/.thunderjar/.data`;

const servers: ReturnType<typeof startViewServer>[] = [];

/** A viewer of `dataDir`'s store on a free port, stopped after the test. */
function serve(dataDir = STORE(), projects?: ViewProjects) {
  const server = startViewServer(sqliteStore(storeFileIn(dataDir), { project: "fixture-0203" }), 0, false, projects);
  servers.push(server);
  return (path: string) => fetch(new URL(path, server.url));
}

afterEach(async () => {
  for (const server of servers.splice(0)) await server.stop(true);
});

describe("0203 recorded executions", () => {
  test("/ is the app's page, with its script", async () => {
    const res = await serve()("/");

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    const html = await res.text();
    expect(html).toContain('<div id="root"></div>');
    expect(html).toMatch(/<script type="module"[^>]* src="[^"]+\.js"/);
  });

  test("/api/tasks/:task: the task's description, as the store has it from its last scoring", async () => {
    expect(await (await serve()("/api/tasks/is-prime")).json()).toEqual({ task: "is-prime", description: "Write an `isPrime` function, with tests." });
  });

  test("/api/tasks/:task/runs: every container run of the task, from every execution, with its scored values", async () => {
    const { task, runs, metrics } = (await (await serve()("/api/tasks/is-prime/runs")).json()) as TaskRuns;

    expect(task).toBe("is-prime");
    expect(runs.length).toBe(44);
    expect(new Set(runs.map((r) => r.executionId)).size).toBe(3);
    expect(metrics.map((m) => m.key)).toContain("isPrimeTests.passRate");
    expect(runs.some((r) => r.values["isPrimeTests.passRate"] !== undefined)).toBe(true);
  });

  test("/api/tasks/:task/runs: none for a task never run", async () => {
    expect(await (await serve()("/api/tasks/no-such-task/runs")).json()).toEqual({ task: "no-such-task", metrics: [], runs: [] });
  });

  test("/api/tasks/:task: no description for a task without one", async () => {
    expect(await (await serve()("/api/tasks/no-such-task")).json()).toEqual({ task: "no-such-task" });
  });

  test("/api/executions: every execution, newest first", async () => {
    const { items: executions, total } = (await (await serve()("/api/executions")).json()) as { items: { executionId: string; testCase: string }[]; total: number };

    expect(total).toBe(4);

    expect(executions.map(({ executionId, testCase }) => [executionId, testCase])).toEqual([
      ["01m430hgt00w0g80g80m3g2102", "two-harnesses"],
      ["01m40g5972dza3k7g3d36k55zw", "example"],
      ["01m3ygz4g89aqh8yey8em0twpq", "two-harnesses"],
      ["01m3vf68s54p5eyn5s3t1ygkdj", "is-prime-baseline"],
    ]);
  });

  test("/api/executions: each with how many of its container runs ended cleanly, and their tokens and cost, over the runs that reported them", async () => {
    const { items: executions } = (await (await serve()("/api/executions")).json()) as { items: { executionId: string; totals: unknown }[] };

    expect(executions.map(({ totals }) => totals)).toEqual([
      { runs: 2, clean: 1, tokens: 9300, withTokens: 1, costUsd: 0.045, withCost: 1 },
      { runs: 0, clean: 0, withTokens: 0, withCost: 0 },
      { runs: 2, clean: 1, withTokens: 0, withCost: 0 },
      { runs: 40, clean: 40, withTokens: 0, withCost: 0 },
    ]);
  });

  test("/api/executions?offset&limit: one page of them, and how many there are in all", async () => {
    const page = (await (await serve()("/api/executions?offset=1&limit=2")).json()) as { items: { executionId: string }[]; total: number };

    expect(page.items.map(({ executionId }) => executionId)).toEqual(["01m40g5972dza3k7g3d36k55zw", "01m3ygz4g89aqh8yey8em0twpq"]);
    expect(page.total).toBe(4);
  });

  test("/api/executions?task: only that task's executions", async () => {
    const page = (await (await serve()("/api/executions?task=is-prime")).json()) as { items: { task: string }[]; total: number };

    expect(page.items.every(({ task }) => task === "is-prime")).toBe(true);
    expect(page.total).toBe(page.items.length);
  });

  test("/api/tasks: each task and how many executions ran it", async () => {
    const tasks = (await (await serve()("/api/tasks")).json()) as { task: string; executions: number }[];

    expect(tasks.reduce((n, { executions }) => n + executions, 0)).toBe(4);
  });

  test("/api/executions/:id: the execution's summary, as show --json prints it, and its container runs by permutation then iteration", async () => {
    const body = (await (await serve()("/api/executions/01m3vf68s54p5eyn5s3t1ygkdj")).json()) as ExecutionPage;

    expect(body.summary.execution).toMatchObject({ testCase: "is-prime-baseline", status: "complete" });
    expect(body.summary.permutations).toHaveLength(8);
    expect(body.summary.permutations[1]!.measures.isPrimeTsExists).toEqual({
      measured: 5,
      metrics: { exists: { kind: "boolean", stat: "rate", value: 1, applicable: 5, notApplicable: 0, failed: [] } },
    });
    expect(body.containerRuns).toHaveLength(40);
    expect(body.containerRuns.slice(0, 6).map(({ permutation, iteration }) => `${permutation}-${iteration}`)).toEqual(["1-1", "1-2", "1-3", "1-4", "1-5", "2-1"]);
  });

  test("/api/executions/:id/runs/:run/reply: one container run's final reply, which the task's runs leave out", async () => {
    const { runs } = (await (await serve()("/api/tasks/is-prime/runs")).json()) as TaskRuns;
    const run = runs.find((r) => r.executionId === "01m430hgt00w0g80g80m3g2102")!;

    const body = await (await serve()(`/api/executions/${run.executionId}/runs/${run.containerRunId}/reply`)).json();

    expect(run).not.toHaveProperty("reply");
    expect(body).toHaveProperty("reply.outcome");
  });

  test("/api/executions/:id/runs/:run/reply of a run not recorded is a 404", async () => {
    const res = await serve()("/api/executions/01m3vf68s54p5eyn5s3t1ygkdj/runs/nope/reply");

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "No container run nope recorded." });
  });

  test("/api/executions/:id of an execution not recorded is a 404", async () => {
    const res = await serve()("/api/executions/nope");

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "No execution nope recorded." });
  });

  test("an unknown path is a 404", async () => {
    const get = serve();

    expect((await get("/api/nope")).status).toBe(404);
    expect((await get("/nope")).status).toBe(404);
  });
});

describe("a copy of 0203's store with postrun images purged", () => {
  test("/api/executions/:id carries each run's purge, in its record and its permutation's summary", async () => {
    const data = `${TMP_DIR}/data-${crypto.randomUUID()}`;
    await $`mkdir -p ${data} && cp -R ${STORE()}/. ${data}`.quiet();
    try {
      const purge = { purgedAt: "2026-11-19T09:00:00.000Z", from: "imageStore", reason: "held leaked keys" } as const;
      await sqliteStore(storeFileIn(data), { project: "fixture-0203" }).markPostrunsPurged("01m3ygz4g89aqh8yey8em0twpq", purge, [{ permutation: 2, iteration: 1 }]);

      const body = (await (await serve(data)("/api/executions/01m3ygz4g89aqh8yey8em0twpq")).json()) as ExecutionPage;

      expect(body.containerRuns.map(({ postrunPurge }) => postrunPurge)).toEqual([undefined, purge]);
      expect(body.summary.permutations.map(({ purged }) => purged)).toEqual([[], [{ run: "2-1", ...purge }]]);
    } finally {
      await $`rm -rf ${data}`.quiet();
    }
  });
});

describe("a store that doesn't exist", () => {
  test("is empty", async () => {
    const res = await serve(`${scenario("0203")}/no-such-store`)("/api/executions");

    expect(await res.json()).toEqual({ items: [], total: 0 });
  });
});

describe("through the CLI", () => {
  test("serves the project's store, and says where", async () => {
    const proc = Bun.spawn(["bun", `${import.meta.dir}/../../index.ts`, "--log-level", "silent", "view", "--port", "0"], { cwd: scenario("0203"), stdout: "pipe", stderr: "pipe" });
    try {
      const reader = proc.stdout.getReader();
      let stdout = "";
      while (!stdout.includes("Open ")) {
        const { value, done } = await reader.read();
        if (done) break;
        stdout += new TextDecoder().decode(value);
      }
      const [viewing, open] = stdout.trim().split("\n");

      expect(viewing).toBe(`Viewing ${storeFileIn(STORE())}`);
      expect(open).toMatch(/^Open http:\/\/localhost:\d+\/$/);
      const { items: executions } = (await (await fetch(`${open!.slice("Open ".length)}api/executions`)).json()) as { items: unknown[] };
      expect(executions).toHaveLength(4);
    } finally {
      proc.kill();
      await proc.exited;
    }
  });

  test("outside a project, without --data-dir, it's an error: there's no config to find the store by", async () => {
    // Outside the repo, whose own .thunderjar/ would otherwise be found above it.
    await using copy = await copyScenarioProject("0101", { outsideRepo: true });
    const { stdout, stderr, exitCode } = await thunderjar(copy.dir, ["view", "--port", "0"]);

    expect(stdout).toBe("");
    expect(stderr).toBe("Error: No .thunderjar/ folder in <PROJECT> or any folder above it. Run `thunderjar init` first.\n");
    expect(exitCode).toBe(1);
  });

  test("--port that isn't a port is an error", async () => {
    const { stderr, exitCode } = await thunderjar(scenario("0203"), ["view", "--port", "http"]);

    expect(stderr).toContain("Invalid port: http");
    expect(exitCode).not.toBe(0);
  });
});

describe("every project, with THUNDERJAR_VIEW_ALL_PROJECTS", () => {
  test("is on only when the variable is 1", () => {
    expect(viewsAllProjects({ THUNDERJAR_VIEW_ALL_PROJECTS: "1" })).toBe(true);
    expect(viewsAllProjects({ THUNDERJAR_VIEW_ALL_PROJECTS: "0" })).toBe(false);
    expect(viewsAllProjects({})).toBe(false);
  });

  test("the projects to pick from include the config's own, by name", () => {
    expect(projectsList(["shop", "allotment"], "garden")).toEqual(["allotment", "garden", "shop"]);
    expect(projectsList(["shop"], "shop")).toEqual(["shop"]);
  });

  test("/api/projects lists the store's projects, and the page's config says to show a selector", async () => {
    const get = serve(STORE(), { all: true, project: "fixture-0203" });
    expect(await (await get("/api/projects")).json()).toEqual(["fixture-0203"]);
    expect(await (await get("/view-config.json")).json()).toEqual({ source: "api", allProjects: true, project: "fixture-0203" });
  });

  test("?project= reads that project's runs: another project has none here", async () => {
    const get = serve(STORE(), { all: true, project: "fixture-0203" });
    expect(((await (await get("/api/executions?project=garden")).json()) as { total: number }).total).toBe(0);
    expect(((await (await get("/api/executions?project=fixture-0203")).json()) as { total: number }).total).toBe(4);
    expect(await (await get("/api/tasks?project=garden")).json()).toEqual([]);
  });

  test("off, /api/projects is a 404 and ?project= is ignored", async () => {
    const get = serve();
    expect((await get("/api/projects")).status).toBe(404);
    expect(((await (await get("/api/executions?project=garden")).json()) as { total: number }).total).toBe(4);
    expect(await (await get("/view-config.json")).json()).toEqual({ source: "api" });
  });
});
