import { RESULT_LEFT_OUT, withoutResultText } from "./resultLeftOut.ts";
import { afterEach, describe, expect, test } from "bun:test";
import type { ContainerRunRecord, ExecutionRecord } from "../../../../services/RunDataStore/RunDataStore.ts";
import { containerRunRows, executionRow } from "../../../../services/RunDataStore/relational/rows.ts";
import { richExecutions, richRuns } from "../../../../services/RunDataStore/relational/samples.ts";
import * as T from "../../../../services/RunDataStore/relational/tables.ts";
import { containerRunId } from "../../../../execution/containerRunId.ts";
import { apiDataSource, cachedDataSource, shownProject, SUPABASE_PAGE, supabaseDataSource, type ViewDataSource } from "./dataSource.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function serve(status: number, body: unknown): string[] {
  const asked: string[] = [];
  globalThis.fetch = (async (url: string) => {
    asked.push(url);
    return Response.json(body, { status });
  }) as unknown as typeof fetch;
  return asked;
}

test("apiDataSource reads the view server's routes, under its base", async () => {
  const asked = serve(200, []);
  const source = apiDataSource("http://host");
  await source.listExecutions({ offset: 25, limit: 25, task: "a b" });
  await source.listTasks();
  await source.getExecution("a/b");
  expect(asked).toEqual([
    "http://host/api/executions?offset=25&limit=25&task=a+b",
    "http://host/api/tasks",
    "http://host/api/executions/a%2Fb",
  ]);
});

test("apiDataSource of a project asks for it on every route but the projects list", async () => {
  const asked = serve(200, []);
  const source = apiDataSource("http://host", "garden shed");
  await source.listProjects();
  await source.listExecutions({ offset: 0, limit: 25 });
  await source.listTasks();
  await source.getExecution("a", "h1");
  await source.getTaskRuns("t");
  expect(asked).toEqual([
    "http://host/api/projects",
    "http://host/api/executions?offset=0&limit=25&project=garden+shed",
    "http://host/api/tasks?project=garden+shed",
    "http://host/api/executions/a?metricsHash=h1&project=garden+shed",
    "http://host/api/tasks/t/runs?project=garden+shed",
  ]);
});

describe(shownProject, () => {
  test("with every project allowed, the URL's project, else the config's", () => {
    expect(shownProject({ source: "api", allProjects: true, project: "shop" }, "?project=garden")).toBe("garden");
    expect(shownProject({ source: "api", allProjects: true, project: "shop" }, "")).toBe("shop");
    expect(shownProject({ source: "api", allProjects: true }, "")).toBeUndefined();
  });

  test("without, the URL's project is ignored", () => {
    expect(shownProject({ source: "api", project: "shop" }, "?project=garden")).toBe("shop");
  });
});

test("apiDataSource rejects with the API's error message", async () => {
  serve(404, { error: "No execution x recorded." });
  expect(apiDataSource().getExecution("x")).rejects.toThrow("No execution x recorded.");
});

describe(supabaseDataSource, () => {
  const config = { url: "https://project.supabase.co/", anonKey: "anon", schema: "shop_viewer", project: "shop" };

  function serveRows(rows: Record<string, unknown[]>): { url: string; headers: Record<string, string> }[] {
    const asked: { url: string; headers: Record<string, string> }[] = [];
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      asked.push({ url, headers: init.headers as Record<string, string> });
      const { pathname, searchParams } = new URL(url);
      // The filters the source uses besides equality: `not.is.null`, and `in.(…)` of quoted values.
      const kept = (row: Record<string, unknown>) =>
        [...searchParams].every(([column, filter]) =>
          filter === "not.is.null" ? row[column] !== null && row[column] !== undefined : filter.startsWith("in.(") ? filter.slice(4, -1).split(",").includes(JSON.stringify(row[column])) : true,
        );
      const all = ((rows[pathname.split("/").at(-1)!] ?? []) as Record<string, unknown>[]).filter(kept);
      const offset = Number(searchParams.get("offset") ?? 0);
      const found = all.slice(offset, offset + Number(searchParams.get("limit") ?? all.length));
      return Response.json(found, { headers: { "Content-Range": `${offset}-${offset + found.length - 1}/${all.length}` } });
    }) as unknown as typeof fetch;
    return asked;
  }

  /** A row as the Data API gives it: JSON columns, selected as text, in JSON's text. */
  const asSelected = (table: T.Table, row: object) =>
    Object.fromEntries(
      Object.entries(row).map(([column, value]) => [column, T.typeOf(table, column) === "json" ? (value === undefined ? null : JSON.stringify(value)) : value]),
    );

  /** The views' rows of `runs`, as migration 4's views give them. */
  function viewsOf(runs: ContainerRunRecord[]): Record<string, unknown[]> {
    const split = runs.map(containerRunRows);
    const withExecution = (table: T.Table, rows: object[]) => rows.map((row) => ({ execution_id: runs[0]!.executionId, ...asSelected(table, row) }));
    return {
      container_runs: split.map((r) => asSelected(T.containerRuns, r.run)),
      permutations: [...new Map(split.map((r) => [r.permutation.permutation, asSelected(T.permutations, r.permutation)])).values()],
      permutation_parameters: [...new Map(split.flatMap((r) => r.parameters).map((p) => [`${p.permutation}${p.axis}`, asSelected(T.permutationParameters, p)])).values()],
      turns: withExecution(T.turns, split.flatMap((r) => r.turns)),
      token_costs: withExecution(T.tokenCosts, split.flatMap((r) => r.tokenCosts)),
      measures: withExecution(T.measures, split.flatMap((r) => r.measures)),
    };
  }

  const [execution] = richExecutions;
  const executionRowOf = (record: ExecutionRecord) => asSelected(T.executions, executionRow(record));

  test("lists every project with executions, and its own, by name, a page at a time", async () => {
    const projects = [...Array.from({ length: SUPABASE_PAGE }, () => ({ project: "garden" })), { project: "allotment" }];
    const asked = serveRows({ executions: projects });
    expect(await supabaseDataSource(config).listProjects()).toEqual(["allotment", "garden", "shop"]);
    expect(asked.length).toBe(2);
  });

  test("reads only its project's executions", async () => {
    const asked = serveRows({ executions: [] });
    await supabaseDataSource({ ...config, project: "garden" }).listExecutions({ offset: 0, limit: 25 });
    expect(asked[0]!.url).toContain("project=eq.garden");
  });

  test("reads the schema's views as the anon role, JSON columns as text", async () => {
    const asked = serveRows({});
    await supabaseDataSource(config).listExecutions({ offset: 0, limit: 25 });

    expect(asked).toEqual([
      {
        url: "https://project.supabase.co/rest/v1/executions?select=project,execution_id,test_case,task,status,started_at,finished_at,shape::text,permutations,iterations,overrides::text,totals&project=eq.shop&order=execution_id.desc&offset=0&limit=25",
        headers: { apikey: "anon", Authorization: "Bearer anon", "Accept-Profile": "shop_viewer", Prefer: "count=exact" },
      },
    ]);
  });

  test("lists each execution with its totals, or empty totals if none are saved yet", async () => {
    const totals = { runs: 2, withTokens: 2, tokens: 10, withCost: 0 };
    serveRows({ executions: [{ ...executionRowOf(execution!), totals }, { ...executionRowOf(richExecutions[1]!), totals: null }] });

    expect(await supabaseDataSource(config).listExecutions({ offset: 0, limit: 25 })).toEqual({
      items: [
        { ...execution!, totals },
        { ...richExecutions[1]!, totals: { runs: 0, withTokens: 0, withCost: 0 } },
      ],
      total: 2,
    });
  });

  test("filters a page by task, and counts executions by task from their tasks alone", async () => {
    const asked = serveRows({ executions: [{ task: "cook" }, { task: "wash" }, { task: "cook" }] });
    const source = supabaseDataSource(config);
    await source.listExecutions({ offset: 10, limit: 10, task: "cook" });

    expect(await source.listTasks()).toEqual([
      { task: "cook", executions: 2 },
      { task: "wash", executions: 1 },
    ]);
    expect(asked.map(({ url }) => decodeURIComponent(new URL(url).search).replace(/select=project,execution_id[^&]*,totals/, "select=…"))).toEqual([
      "?select=…&project=eq.shop&task=eq.cook&order=execution_id.desc&offset=10&limit=10",
      "?select=task&project=eq.shop",
    ]);
  });

  test("gets an execution's container runs put together from their rows, as recorded, but for what the viewer reads later", async () => {
    const runs = (Object.values(richRuns) as ContainerRunRecord[]).sort((a, b) => a.permutation - b.permutation || a.iteration - b.iteration);
    serveRows({ executions: [executionRowOf(execution!)], ...viewsOf(runs) });

    const page = await supabaseDataSource(config).getExecution(execution!.executionId);

    // Result files' text, stderr and replies are read only when they're shown.
    const listed = (run: ContainerRunRecord) => {
      const { reply: _, ...rest } = withoutResultText(run);
      return { ...rest, ...(run.harnessStderr !== undefined && { harnessStderr: null }), ...(rest.turns && { turns: rest.turns.map(({ reply: _r, ...t }) => ({ ...t, harnessStderr: null })) }) };
    };
    expect(page.containerRuns.map(listed)).toEqual(runs.map(listed));
    expect(page.summary.execution).toEqual(execution!);
  });

  test("reads no result file's text for runs that ended cleanly, only whether there's one", async () => {
    const clean = { ...richRuns.plain, harnessResult: "a long event stream" };
    const asked = serveRows({ executions: [executionRowOf(execution!)], ...viewsOf([clean]) });

    const { containerRuns } = await supabaseDataSource(config).getExecution(execution!.executionId);

    expect(containerRuns[0]!.harnessResult).toBe(RESULT_LEFT_OUT);
    expect(asked.filter(({ url }) => url.includes("harness_result") && !url.includes("harness_result=not.is.null"))).toEqual([]);
  });

  test("reads a run's reply on its own, its last turn's", async () => {
    const asked = serveRows({ turns: [{ execution_id: "01K", container_run_id: "01K-h1-i00", turn: 2, reply: JSON.stringify({ outcome: "collected", text: "done" }) }] });

    expect(await supabaseDataSource(config).getReply("01K", "01K-h1-i00")).toEqual({ reply: { outcome: "collected", text: "done" } });
    expect(new URL(asked[0]!.url).search).toBe("?select=reply::text&execution_id=eq.01K&container_run_id=eq.01K-h1-i00&order=turn.desc&limit=1");
  });

  test("lists runs without reading any reply or stderr", async () => {
    const asked = serveRows({ executions: [executionRowOf(execution!)], ...viewsOf([richRuns.plain]) });

    await supabaseDataSource(config).getExecution(execution!.executionId);

    expect(asked.filter(({ url }) => url.includes("/turns?") && /reply|harness_stderr/.test(url))).toEqual([]);
  });

  test("reads the stderr of a run that didn't end cleanly, for its failure hint", async () => {
    const failed = { ...richRuns.plain, execution: { ...richRuns.plain.execution, exitCode: 1 }, harnessStderr: "disk full\n" };
    serveRows({ executions: [executionRowOf(execution!)], ...viewsOf([failed]) });

    const { summary } = await supabaseDataSource(config).getExecution(execution!.executionId);

    expect(summary.permutations[0]!.unclean[0]!.why).toBe("disk full");
  });

  test("reads the result file of a run that didn't end cleanly, for its failure hint", async () => {
    const failed = { ...richRuns.plain, execution: { ...richRuns.plain.execution, exitCode: 1 }, harnessResult: "boom: out of memory", harnessStderr: null };
    serveRows({ executions: [executionRowOf(execution!)], ...viewsOf([failed]) });

    const { summary, containerRuns } = await supabaseDataSource(config).getExecution(execution!.executionId);

    expect(summary.permutations[0]!.unclean[0]!.why).toBe("boom: out of memory");
    expect(containerRuns[0]!.harnessResult).toBe(RESULT_LEFT_OUT);
  });

  test("works out the summary from the store's metric views: the task's description, the newest group, its metrics, and each run's values; with no project code", async () => {
    const [scored, outdated] = [richRuns.plain, { ...richRuns.plain, iteration: 2 }];
    const views = viewsOf([scored, outdated]);
    const runRow = (run: ContainerRunRecord, metricsHash: string) => ({ ...containerRunRows(run).run, metrics_hash: metricsHash });
    const asked = serveRows({
      executions: [executionRowOf(execution!)],
      ...views,
      container_runs: [asSelected(T.containerRuns, runRow(scored, "now")), asSelected(T.containerRuns, runRow(outdated, "before"))],
      tasks: [{ description: "Write isPrime." }],
      harnesses: [{ harness: "alpha", collectors_version: 2 }],
      metric_groups: [
        { metrics_hash: "before", latest_execution_id: "01K0", runs: 9 },
        { metrics_hash: "now", latest_execution_id: execution!.executionId, runs: 1 },
      ],
      group_metrics: [{ task: "is-prime", measurement: "tests", metric: "passes", metric_hash: "p", measurement_hash: "f", stat: "rate", better: "higher", score_source: "<default score>" }],
      metric_values: [
        { execution_id: execution!.executionId, container_run_id: containerRunId(scored), pass: 1, measurement: "tests", metric: "passes", metric_hash: "p", scored_at: "2026-12-01", outcome: "scored", value: 1, message: null },
      ],
    });

    const { summary } = await supabaseDataSource(config).getExecution(execution!.executionId);

    expect(summary.description).toBe("Write isPrime.");
    expect(summary.metricsHash).toBe("now");
    expect(summary.measurements).toEqual([{ name: "tests", metrics: [{ name: "passes", stat: "rate", kind: "boolean", better: "higher" }] }]);
    expect(summary.permutations[0]!.measures.tests!.metrics.passes).toMatchObject({ value: 1, applicable: 1 });
    expect(summary.permutations[0]!.outdated).toEqual([{ run: "1-2", purged: false }]);
    expect(summary.permutations[0]!.olderCollectors.map((o) => o.run)).toEqual(["1-1", "1-2"]);
    expect(asked.some(({ url }) => url.includes("/group_metrics?") && url.includes("metrics_hash=eq.now"))).toBe(true);
  });

  test("gets every container run of a task, from each of its executions, with its values under the task's metrics", async () => {
    const run = richRuns.plain;
    serveRows({
      executions: [executionRowOf(execution!)],
      ...viewsOf([run]),
      container_runs: [asSelected(T.containerRuns, { ...containerRunRows(run).run, metrics_hash: "now" })],
      metric_groups: [{ metrics_hash: "now", latest_execution_id: execution!.executionId, runs: 1 }],
      group_metrics: [{ task: "is-prime", measurement: "tests", metric: "passes", metric_hash: "p", measurement_hash: "f", stat: "rate", better: "higher", score_source: "<default score>" }],
      metric_values: [
        { execution_id: execution!.executionId, container_run_id: containerRunId(run), pass: 1, measurement: "tests", metric: "passes", metric_hash: "p", scored_at: "2026-12-01", outcome: "scored", value: 1, message: null },
      ],
    });

    const { runs, metrics } = await supabaseDataSource(config).getTaskRuns("is-prime");

    expect(metrics.map((m) => m.key)).toEqual(["tests.passes"]);
    expect(runs.map((r) => [r.containerRunId, r.values])).toEqual([[containerRunId(run), { "tests.passes": 1 }]]);
  });

  test("gets a task's description from the tasks view", async () => {
    serveRows({ tasks: [{ description: "Write isPrime." }] });

    expect(await supabaseDataSource(config).getTask("is-prime")).toEqual({ task: "is-prime", description: "Write isPrime." });
  });

  test("reads an execution's rows a page at a time", async () => {
    const many = Object.fromEntries(Array.from({ length: SUPABASE_PAGE + 1 }, (_, i) => [`m${i}`, richRuns.plain.result.tests!]));
    const run = { ...richRuns.plain, result: many };
    const asked = serveRows({ executions: [executionRowOf(execution!)], ...viewsOf([run]) });

    const { containerRuns } = await supabaseDataSource(config).getExecution(run.executionId);

    expect(Object.keys(containerRuns[0]!.result)).toHaveLength(SUPABASE_PAGE + 1);
    expect(asked.filter(({ url }) => new URL(url).pathname.endsWith("/measures"))).toHaveLength(2);
  });

  test("rejects for an execution not recorded", async () => {
    serveRows({});
    expect(supabaseDataSource(config).getExecution("x")).rejects.toThrow("No execution x recorded.");
  });

  test("rejects with Supabase's message and hint", async () => {
    serve(406, { message: "Invalid schema: shop_viewer", hint: "Only the following schemas are exposed: public" });
    expect(supabaseDataSource(config).listExecutions({ offset: 0, limit: 25 })).rejects.toThrow("Supabase: Invalid schema: shop_viewer (Only the following schemas are exposed: public)");
  });
});

describe(cachedDataSource, () => {
  function counting() {
    const asked: string[] = [];
    let fail = false;
    const source: ViewDataSource = {
      listProjects: async () => [],
      listExecutions: async () => ({ items: [], total: 0 }),
      listTasks: async () => [],
      getExecution: async () => ({}) as never,
      getTaskRuns: async (task) => ({ task, metrics: [], runs: [] }),
      getReply: async () => ({}),
      getTask: async (task) => {
        asked.push(task);
        if (fail) throw new Error("down");
        return { task };
      },
    };
    return { source, asked, failNext: (f: boolean) => (fail = f) };
  }

  test("asks once for the same thing while it's fresh, so a prefetch serves the click after it", async () => {
    const { source, asked } = counting();
    const cached = cachedDataSource(source);
    cached.prefetch((s) => s.getTask("milk"));
    await cached.getTask("milk");
    await cached.getTask("bread");
    expect(asked).toEqual(["milk", "bread"]);
  });

  test("asks again once the answer is stale", async () => {
    const { source, asked } = counting();
    let time = 0;
    const cached = cachedDataSource(source, 1000, () => time);
    await cached.getTask("milk");
    time = 1000;
    await cached.getTask("milk");
    expect(asked).toEqual(["milk", "milk"]);
  });

  test("doesn't keep a failure", async () => {
    const { source, asked, failNext } = counting();
    const cached = cachedDataSource(source);
    failNext(true);
    expect(cached.getTask("milk")).rejects.toThrow("down");
    await Bun.sleep(0);
    failNext(false);
    expect(await cached.getTask("milk")).toEqual({ task: "milk" });
    expect(asked).toEqual(["milk", "milk"]);
  });
});
