import { afterEach, describe, expect, test } from "bun:test";
import { apiDataSource, supabaseDataSource } from "./dataSource.ts";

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
  await source.listExecutions();
  await source.getExecution("a/b");
  expect(asked).toEqual(["http://host/api/executions", "http://host/api/executions/a%2Fb"]);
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
      return Response.json(rows[view] ?? []);
    }) as unknown as typeof fetch;
    return asked;
  }

  test("reads the schema's views as the anon role", async () => {
    const asked = serveRows({});
    await supabaseDataSource(config).listExecutions();

    expect(asked).toEqual([
      {
        url: "https://project.supabase.co/rest/v1/executions?select=record,totals&order=execution_id.desc",
        headers: { apikey: "anon", Authorization: "Bearer anon", "Accept-Profile": "shop_viewer" },
      },
    ]);
  });

  test("lists each record with its totals, or empty totals if none are saved yet", async () => {
    const totals = { runs: 2, withTokens: 2, tokens: 10, withCost: 0 };
    serveRows({ executions: [{ record: { executionId: "b" }, totals }, { record: { executionId: "a" }, totals: null }] });

    expect(await supabaseDataSource(config).listExecutions()).toEqual([
      { executionId: "b", totals },
      { executionId: "a", totals: { runs: 0, withTokens: 0, withCost: 0 } },
    ] as never);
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
    expect(supabaseDataSource(config).listExecutions()).rejects.toThrow("Supabase: Invalid schema: shop_viewer (Only the following schemas are exposed: public)");
  });
});
