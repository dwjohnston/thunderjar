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

import { describe, expect, test } from "bun:test";
import { containerRunId } from "../../domain/containerRunId.ts";
import { executionPage } from "../../domain/viewData.ts";
import { FakeHttp } from "../Http/FakeHttp.ts";
import type { ContainerRunRecord, ExecutionRecord } from "./RunDataStore.ts";
import { containerRunRows, executionRow } from "./relational/rows.ts";
import { richExecutions, richRuns } from "./relational/samples.ts";
import * as T from "./relational/tables.ts";
import { createSupabaseReader, SUPABASE_PAGE } from "./supabaseReader.ts";

const config = { url: "https://project.supabase.co/", anonKey: "anon", schema: "shop_viewer" };

/** A Data API whose views hold `rows`, by view name, paged by `offset` and `limit`. */
function dataApi(rows: Record<string, unknown[]>): FakeHttp {
  return new FakeHttp().on(
    () => true,
    ({ url }) => {
      const { pathname, searchParams } = new URL(url);
      const all = rows[pathname.split("/").at(-1)!] ?? [];
      const offset = Number(searchParams.get("offset") ?? 0);
      const found = all.slice(offset, offset + Number(searchParams.get("limit") ?? all.length));
      return Response.json(found, { headers: { "Content-Range": `${offset}-${offset + found.length - 1}/${all.length}` } });
    },
  );
}

/** A row as the Data API gives it: JSON columns, selected as text, in JSON's text. */
const asSelected = (table: T.Table, row: object) =>
  Object.fromEntries(Object.entries(row).map(([column, value]) => [column, T.typeOf(table, column) === "json" ? (value === undefined ? null : JSON.stringify(value)) : value]));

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

describe(createSupabaseReader, () => {
  test("reads the schema's views as the anon role, JSON columns as text", async () => {
    const http = dataApi({});
    await createSupabaseReader(config, http).executionsPage({ offset: 0, limit: 25 });

    expect(http.requests.map(({ url, headers }) => ({ url, headers }))).toEqual([
      {
        url: "https://project.supabase.co/rest/v1/executions?select=execution_id,test_case,task,status,started_at,finished_at,shape::text,permutations,iterations,overrides::text,totals&order=execution_id.desc&offset=0&limit=25",
        headers: { apikey: "anon", authorization: "Bearer anon", "accept-profile": "shop_viewer", prefer: "count=exact" },
      },
    ]);
  });

  test("lists each execution with its totals, or empty totals if none are saved yet", async () => {
    const totals = { runs: 2, withTokens: 2, tokens: 10, withCost: 0 };
    const http = dataApi({ executions: [{ ...executionRowOf(execution!), totals }, { ...executionRowOf(richExecutions[1]!), totals: null }] });

    expect(await createSupabaseReader(config, http).executionsPage({ offset: 0, limit: 25 })).toEqual({
      items: [
        { ...execution!, totals },
        { ...richExecutions[1]!, totals: { runs: 0, withTokens: 0, withCost: 0 } },
      ],
      total: 2,
    });
  });

  test("filters a page by task, and reads every execution's task alone", async () => {
    const http = dataApi({ executions: [{ task: "cook" }, { task: "wash" }, { task: "cook" }] });
    const reader = createSupabaseReader(config, http);
    await reader.executionsPage({ offset: 10, limit: 10, task: "cook" });

    expect(await reader.executionTasks()).toEqual([{ task: "cook" }, { task: "wash" }, { task: "cook" }]);
    expect(http.requests.map(({ url }) => decodeURIComponent(new URL(url).search).replace(/select=execution_id[^&]*,totals/, "select=…"))).toEqual([
      "?select=…&task=eq.cook&order=execution_id.desc&offset=10&limit=10",
      "?select=task",
    ]);
  });

  test("gets an execution, and its container runs put together from their rows, as recorded", async () => {
    const runs = (Object.values(richRuns) as ContainerRunRecord[]).sort((a, b) => a.permutation - b.permutation || a.iteration - b.iteration);
    const reader = createSupabaseReader(config, dataApi({ executions: [executionRowOf(execution!)], ...viewsOf(runs) }));

    expect(await reader.getExecution(execution!.executionId)).toEqual(execution!);
    expect(await reader.containerRunsOf(execution!.executionId)).toEqual(runs);
  });

  test("an execution's page is summarised from the metric views: the task's description, the newest group, its metrics, and each run's values", async () => {
    const [scored, outdated] = [richRuns.plain, { ...richRuns.plain, iteration: 2 }];
    const views = viewsOf([scored, outdated]);
    const runRow = (run: ContainerRunRecord, metricsHash: string) => ({ ...containerRunRows(run).run, metrics_hash: metricsHash });
    const http = dataApi({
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

    const { summary } = (await executionPage(createSupabaseReader(config, http), execution!.executionId))!;

    expect(summary.description).toBe("Write isPrime.");
    expect(summary.metricsHash).toBe("now");
    expect(summary.measurements).toEqual([{ name: "tests", metrics: [{ name: "passes", stat: "rate", kind: "boolean", better: "higher" }] }]);
    expect(summary.permutations[0]!.measures.tests!.metrics.passes).toMatchObject({ value: 1, applicable: 1 });
    expect(summary.permutations[0]!.outdated).toEqual([{ run: "1-2", purged: false }]);
    expect(summary.permutations[0]!.olderCollectors.map((o) => o.run)).toEqual(["1-1", "1-2"]);
    expect(http.requests.some(({ url }) => url.includes("/group_metrics?") && url.includes("metrics_hash=eq.now"))).toBe(true);
  });

  test("a run's scores are the metric values of its current pass, last scored; a run never scored has none", async () => {
    const value = { measurement: "tests", metric: "passes", metric_hash: "p", outcome: "scored", message: null };
    const http = dataApi({
      container_runs: [
        { container_run_id: "a", metrics_hash: "now", measured_pass: 2 },
        { container_run_id: "b", metrics_hash: null, measured_pass: 1 },
      ],
      metric_values: [
        { ...value, container_run_id: "a", pass: 1, scored_at: "2026-12-03", value: 0 },
        { ...value, container_run_id: "a", pass: 2, scored_at: "2026-12-01", value: 0 },
        { ...value, container_run_id: "a", pass: 2, scored_at: "2026-12-02", value: 1 },
        { ...value, container_run_id: "b", pass: 1, scored_at: "2026-12-02", value: 1 },
      ],
    });

    expect(await createSupabaseReader(config, http).scoresOf("x")).toEqual([
      { containerRunId: "a", pass: 2, metricsHash: "now", scoredAt: "2026-12-02", values: [{ measurement: "tests", metric: "passes", metricHash: "p", outcome: "scored", value: 1 }] },
    ]);
  });

  test("a task's comparison has its description, from the tasks view", async () => {
    const http = dataApi({ tasks: [{ description: "Write isPrime." }] });

    expect(await createSupabaseReader(config, http).comparisonOf("is-prime")).toEqual({ task: "is-prime", description: "Write isPrime.", groups: [], metrics: [], collectorsVersions: {} });
  });

  test("reads an execution's rows a page at a time", async () => {
    const many = Object.fromEntries(Array.from({ length: SUPABASE_PAGE + 1 }, (_, i) => [`m${i}`, richRuns.plain.result.tests!]));
    const run = { ...richRuns.plain, result: many };
    const http = dataApi({ executions: [executionRowOf(execution!)], ...viewsOf([run]) });

    const containerRuns = await createSupabaseReader(config, http).containerRunsOf(run.executionId);

    expect(Object.keys(containerRuns[0]!.result)).toHaveLength(SUPABASE_PAGE + 1);
    expect(http.requests.filter(({ url }) => new URL(url).pathname.endsWith("/measures"))).toHaveLength(2);
  });

  test("an execution not recorded is undefined", async () => {
    expect(await createSupabaseReader(config, dataApi({})).getExecution("x")).toBeUndefined();
  });

  test("rejects with Supabase's message and hint", async () => {
    const http = new FakeHttp().on(() => true, Response.json({ message: "Invalid schema: shop_viewer", hint: "Only the following schemas are exposed: public" }, { status: 406 }));

    expect(createSupabaseReader(config, http).executionsPage({ offset: 0, limit: 25 })).rejects.toThrow("Supabase: Invalid schema: shop_viewer (Only the following schemas are exposed: public)");
  });
});
