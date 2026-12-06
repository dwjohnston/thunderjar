// A record split into the relational store's rows, and put back together, is the record it was.
import { describe, expect, test } from "bun:test";
import type { ContainerRunRecord, ExecutionRecord } from "../RunDataStore.ts";
import { containerRunFromRows, containerRunRows, executionFromRow, executionRow } from "./rows.ts";
import { richRuns, richExecutions } from "./samples.ts";

const roundTrip = (record: ContainerRunRecord) => {
  const rows = containerRunRows(record);
  return containerRunFromRows({ run: rows.run, permutation: rows.permutation, parameters: rows.parameters, turns: rows.turns, tokenCosts: rows.tokenCosts, measures: rows.measures });
};

describe(executionRow, () => {
  test.each(richExecutions.map((e) => [e.executionId, e] as [string, ExecutionRecord]))("%s comes back as it was", (_, record) => {
    expect(executionFromRow(executionRow(record))).toEqual(record);
  });
});

describe(containerRunRows, () => {
  test.each(Object.entries(richRuns))("a run %s comes back as it was", (_, record) => {
    expect(roundTrip(record)).toEqual(record);
  });

  test("a run's ID is its execution, abbreviated permutation hash and iteration", () => {
    expect(containerRunRows(richRuns.plain).run.container_run_id).toBe("01KAAAAAAAAAAAAAAAAAAAAAAA-h11111111-i00");
  });

  test("how a run ended is a column", () => {
    expect(Object.fromEntries(Object.entries(richRuns).map(([name, run]) => [name, containerRunRows(run).run.ended]))).toEqual({
      plain: "exited",
      remeasured: "exited",
      timedOut: "timedOut",
      failedToStart: "failedToStart",
      abandonedBeforeStart: "abandonedBeforeStart",
      abandonedRunning: "abandonedRunning",
      severalTurns: "exited",
      purged: "exited",
      old: "exited",
    });
  });

  test("each pass of measures is its own rows, the latest the run's measured pass", () => {
    const rows = containerRunRows(richRuns.remeasured);

    expect(rows.run.measured_pass).toBe(3);
    expect(rows.measures.map((m) => [m.pass, m.measurement])).toEqual([
      [1, "tests"],
      [2, "tests"],
      [3, "tests"],
      [3, "todos"],
    ]);
  });

  test("an unmeasured run has no measured pass", () => {
    expect(containerRunRows(richRuns.failedToStart).run.measured_pass).toBeNull();
  });

  test("a single prompt is one turn; several are one row each", () => {
    expect(containerRunRows(richRuns.plain).turns.map((t) => t.turn)).toEqual([1]);
    expect(containerRunRows(richRuns.severalTurns).turns.map((t) => [t.turn, t.exit_code])).toEqual([
      [1, 0],
      [2, 0],
    ]);
  });

  test("token costs are a row per model; why there are none is the outcome", () => {
    expect(containerRunRows(richRuns.plain).tokenCosts.map((t) => [t.model, t.cost_usd])).toEqual([
      ["small-001", 0.5],
      ["big-002", null],
    ]);
    expect(containerRunRows(richRuns.timedOut).run.token_costs_outcome).toBe("absent");
  });

  test("a purge is its three columns", () => {
    const { purged_at, purged_from, purge_reason } = containerRunRows(richRuns.purged).run;
    expect({ purged_at, purged_from, purge_reason }).toEqual({ purged_at: "2026-11-19T09:00:00.000Z", purged_from: "both", purge_reason: "held leaked keys" });
  });
});
