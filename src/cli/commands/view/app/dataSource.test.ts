import { describe, expect, test } from "bun:test";
import { runTotals } from "../../../../domain/runFacts.ts";
import { FakeClock } from "../../../../services/Clock/FakeClock.ts";
import { FakeHttp } from "../../../../services/Http/FakeHttp.ts";
import { FakeRunDataStore } from "../../../../services/RunDataStore/FakeRunDataStore.ts";
import { richExecutions, richRuns } from "../../../../services/RunDataStore/relational/samples.ts";
import { apiDataSource, cachedDataSource, readerDataSource, type ViewDataSource } from "./dataSource.ts";

describe(apiDataSource, () => {
  test("reads the view server's routes, under its base", async () => {
    const http = new FakeHttp().on(() => true, Response.json([]));
    const source = apiDataSource(http, "http://host");
    await source.listExecutions({ offset: 25, limit: 25, task: "a b" });
    await source.listTasks();
    await source.getExecution("a/b");
    await source.getExecution("c", "abc");
    await source.getTask("a b");

    expect(http.requests.map(({ url }) => url)).toEqual([
      "http://host/api/executions?offset=25&limit=25&task=a+b",
      "http://host/api/tasks",
      "http://host/api/executions/a%2Fb",
      "http://host/api/executions/c?metricsHash=abc",
      "http://host/api/tasks/a%20b",
    ]);
  });

  test("rejects with the API's error message", async () => {
    const http = new FakeHttp().on(() => true, Response.json({ error: "No execution x recorded." }, { status: 404 }));

    expect(apiDataSource(http, "http://host").getExecution("x")).rejects.toThrow("No execution x recorded.");
  });
});

describe(readerDataSource, () => {
  /** A store of the sample executions, and the first one's runs, read as the viewer reads one without a server. */
  function source() {
    const store = new FakeRunDataStore({ executions: richExecutions, containerRuns: [richRuns.plain, richRuns.severalTurns] });
    store.totalsOf = runTotals;
    return readerDataSource({ ...bound(store), executionTasks: () => store.listExecutions() });
  }
  const bound = (store: FakeRunDataStore) => ({
    executionsPage: store.executionsPage.bind(store),
    getExecution: store.getExecution.bind(store),
    containerRunsOf: store.containerRunsOf.bind(store),
    scoresOf: store.scoresOf.bind(store),
    comparisonOf: store.comparisonOf.bind(store),
  });

  test("lists a page of executions, newest first, with their totals", async () => {
    const page = await source().listExecutions({ offset: 0, limit: 1 });

    expect(page.total).toBe(2);
    expect(page.items.map(({ executionId, totals }) => [executionId, totals.runs])).toEqual([[richExecutions[1]!.executionId, 0]]);
  });

  test("counts the executions of each task", async () => {
    expect(await source().listTasks()).toEqual([
      { task: "is-prime", executions: 1 },
      { task: "wait", executions: 1 },
    ]);
  });

  test("gets an execution's summary and its container runs", async () => {
    const page = await source().getExecution(richExecutions[0]!.executionId);

    expect(page.summary.execution).toEqual(richExecutions[0]!);
    expect(page.summary.permutations.map(({ permutation, iterations }) => [permutation, iterations])).toEqual([[1, 1], [2, 1]]);
    expect(page.containerRuns).toEqual([richRuns.plain, richRuns.severalTurns]);
  });

  test("rejects for an execution not recorded", async () => {
    expect(source().getExecution("x")).rejects.toThrow("No execution x recorded.");
  });

  test("gets a task, without a description if the store has none", async () => {
    expect(await source().getTask("is-prime")).toEqual({ task: "is-prime" });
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
    return { source, asked, clock: new FakeClock(), failNext: (f: boolean) => (fail = f) };
  }

  test("asks once for the same thing while it's fresh, so a prefetch serves the click after it", async () => {
    const { source, asked, clock } = counting();
    const cached = cachedDataSource(source, clock);
    cached.prefetch((s) => s.getTask("milk"));
    await cached.getTask("milk");
    await cached.getTask("bread");
    expect(asked).toEqual(["milk", "bread"]);
  });

  test("asks again once the answer is stale", async () => {
    const { source, asked } = counting();
    const clock = new FakeClock();
    const cached = cachedDataSource(source, clock, 1000);
    await cached.getTask("milk");
    await clock.advance(1000);
    await cached.getTask("milk");
    expect(asked).toEqual(["milk", "milk"]);
  });

  test("doesn't keep a failure", async () => {
    const { source, asked, clock, failNext } = counting();
    const cached = cachedDataSource(source, clock);
    failNext(true);
    expect(cached.getTask("milk")).rejects.toThrow("down");
    await Promise.resolve();
    await Promise.resolve();
    failNext(false);
    expect(await cached.getTask("milk")).toEqual({ task: "milk" });
    expect(asked).toEqual(["milk", "milk"]);
  });
});
