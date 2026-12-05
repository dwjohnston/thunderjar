import { afterEach, describe, expect, test } from "bun:test";
import type { ContainerRunRecord, ExecutionRecord } from "../../../../services/RunDataStore/RunDataStore.ts";
import { containerRunRows, executionRow } from "../../../../services/RunDataStore/relational/rows.ts";
import { richExecutions, richRuns } from "../../../../services/RunDataStore/relational/samples.ts";
import * as T from "../../../../services/RunDataStore/relational/tables.ts";
import { apiDataSource, cachedDataSource, SUPABASE_PAGE, supabaseDataSource, type ViewDataSource } from "./dataSource.ts";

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

test("apiDataSource rejects with the API's error message", async () => {
  serve(404, { error: "No execution x recorded." });
  expect(apiDataSource().getExecution("x")).rejects.toThrow("No execution x recorded.");
});

describe(supabaseDataSource, () => {
  const config = { url: "https://project.supabase.co/", anonKey: "anon", schema: "shop_viewer" };

  function serveRows(rows: Record<string, unknown[]>): { url: string; headers: Record<string, string> }[] {
    const asked: { url: string; headers: Record<string, string> }[] = [];
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      asked.push({ url, headers: init.headers as Record<string, string> });
      const { pathname, searchParams } = new URL(url);
      const all = rows[pathname.split("/").at(-1)!] ?? [];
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

  test("reads the schema's views as the anon role, JSON columns as text", async () => {
    const asked = serveRows({});
    await supabaseDataSource(config).listExecutions({ offset: 0, limit: 25 });

    expect(asked).toEqual([
      {
        url: "https://project.supabase.co/rest/v1/executions?select=execution_id,test_case,task,status,started_at,finished_at,shape::text,permutations,iterations,overrides::text,totals&order=execution_id.desc&offset=0&limit=25",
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
    expect(asked.map(({ url }) => decodeURIComponent(new URL(url).search).replace(/select=execution_id[^&]*,totals/, "select=…"))).toEqual([
      "?select=…&task=eq.cook&order=execution_id.desc&offset=10&limit=10",
      "?select=task",
    ]);
  });

  test("gets an execution's saved summary, and its container runs put together from their rows, as recorded", async () => {
    const runs = (Object.values(richRuns) as ContainerRunRecord[]).sort((a, b) => a.permutation - b.permutation || a.iteration - b.iteration);
    serveRows({ execution_summaries: [{ summary: { title: "s" } }], ...viewsOf(runs) });

    expect(await supabaseDataSource(config).getExecution(execution!.executionId)).toEqual({ summary: { title: "s" }, containerRuns: runs } as never);
  });

  test("reads an execution's rows a page at a time", async () => {
    const many = Object.fromEntries(Array.from({ length: SUPABASE_PAGE + 1 }, (_, i) => [`m${i}`, richRuns.plain.result.tests!]));
    const run = { ...richRuns.plain, result: many };
    const asked = serveRows({ execution_summaries: [{ summary: {} }], ...viewsOf([run]) });

    const { containerRuns } = await supabaseDataSource(config).getExecution(run.executionId);

    expect(Object.keys(containerRuns[0]!.result)).toHaveLength(SUPABASE_PAGE + 1);
    expect(asked.filter(({ url }) => new URL(url).pathname.endsWith("/measures"))).toHaveLength(2);
  });

  test("rejects for an execution with no saved summary", async () => {
    serveRows({});
    expect(supabaseDataSource(config).getExecution("x")).rejects.toThrow("No summary saved for execution x");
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
      listExecutions: async () => ({ items: [], total: 0 }),
      listTasks: async () => [],
      getExecution: async () => ({}) as never,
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
