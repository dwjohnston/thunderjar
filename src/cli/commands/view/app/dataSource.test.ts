import { afterEach, describe, expect, test } from "bun:test";
import { apiDataSource, cachedDataSource, supabaseDataSource, type ViewDataSource } from "./dataSource.ts";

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
      const view = new URL(url).pathname.split("/").at(-1)!;
      const found = rows[view] ?? [];
      return Response.json(found, { headers: { "Content-Range": `0-${found.length - 1}/${found.length}` } });
    }) as unknown as typeof fetch;
    return asked;
  }

  test("reads the schema's views as the anon role", async () => {
    const asked = serveRows({});
    await supabaseDataSource(config).listExecutions({ offset: 0, limit: 25 });

    expect(asked).toEqual([
      {
        url: "https://project.supabase.co/rest/v1/executions?select=record,totals&order=execution_id.desc&offset=0&limit=25",
        headers: { apikey: "anon", Authorization: "Bearer anon", "Accept-Profile": "shop_viewer", Prefer: "count=exact" },
      },
    ]);
  });

  test("lists each record with its totals, or empty totals if none are saved yet", async () => {
    const totals = { runs: 2, withTokens: 2, tokens: 10, withCost: 0 };
    serveRows({ executions: [{ record: { executionId: "b" }, totals }, { record: { executionId: "a" }, totals: null }] });

    expect(await supabaseDataSource(config).listExecutions({ offset: 0, limit: 25 })).toEqual({
      items: [
        { executionId: "b", totals },
        { executionId: "a", totals: { runs: 0, withTokens: 0, withCost: 0 } },
      ],
      total: 2,
    } as never);
  });

  test("filters a page by task, and counts executions by task from their tasks alone", async () => {
    const asked = serveRows({ executions: [{ task: "cook" }, { task: "wash" }, { task: "cook" }] });
    const source = supabaseDataSource(config);
    await source.listExecutions({ offset: 10, limit: 10, task: "cook" });

    expect(await source.listTasks()).toEqual([
      { task: "cook", executions: 2 },
      { task: "wash", executions: 1 },
    ]);
    expect(asked.map(({ url }) => decodeURIComponent(new URL(url).search))).toEqual([
      "?select=record,totals&record->>task=eq.cook&order=execution_id.desc&offset=10&limit=10",
      "?select=task:record->>task",
    ]);
  });

  test("gets an execution's saved summary and its container runs", async () => {
    const asked = serveRows({ execution_summaries: [{ summary: { title: "s" } }], container_runs: [{ record: { run: 1 } }, { record: { run: 2 } }] });

    expect(await supabaseDataSource(config).getExecution("a/b")).toEqual({ summary: { title: "s" }, containerRuns: [{ run: 1 }, { run: 2 }] } as never);
    expect(asked.map(({ url }) => new URL(url).search)).toEqual([
      "?select=summary&execution_id=eq.a%2Fb",
      "?select=record&execution_id=eq.a%2Fb&order=permutation,iteration",
    ]);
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
