import { afterEach, expect, test } from "bun:test";
import { apiDataSource } from "./dataSource.ts";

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
