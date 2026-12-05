import { describe, expect, test } from "bun:test";
import { FakeRunDataStore } from "../services/RunDataStore/FakeRunDataStore.ts";
import { RunDataStoreError, type ContainerRunRecord, type ExecutionRecord } from "../services/RunDataStore/RunDataStore.ts";
import { summariseExecution } from "./executionSummary.ts";
import { saveSummary } from "./saveSummary.ts";

const execution: ExecutionRecord = {
  executionId: "01kfa1bgz0aaaaaaaaaaaaaaaa",
  testCase: "two-harnesses",
  task: "is-prime",
  startedAt: "2026-11-01T02:00:00.000Z",
  finishedAt: "2026-11-01T02:01:00.000Z",
  status: "complete",
  matrix: { shape: [1, 1, 1, 1, 1], permutations: 1, iterations: 1 },
};

const run = {
  executionId: execution.executionId,
  testCase: "two-harnesses",
  task: "is-prime",
  permutation: 1,
  permutationHash: "1".repeat(64),
  iteration: 1,
  postrunImage: "thunderjar-postrun:1-1",
  ranAt: "2026-11-01T02:00:00.000Z",
  parameters: {
    baseImage: { name: "node20", parameterHash: "a".repeat(64) },
    codeState: { name: "baseline", parameterHash: "b".repeat(64) },
    promptSet: { name: "snerk", parameterHash: "c".repeat(64) },
    harnessModel: { name: "fake-harness-alpha@1.0.0/fake-model-small", parameterHash: "d".repeat(64) },
    initialPrompt: { name: "plain", parameterHash: "e".repeat(64) },
  },
  harnessModel: { harness: "fake-harness-alpha", version: "1.0.0", model: "fake-model-small", modelId: "fake-model-small-001" },
  execution: { startedAt: 1793498400000, finishedAt: 1793498400250, exitCode: 0 },
  result: {},
} as ContainerRunRecord;

describe(saveSummary, () => {
  test("saves the execution's summary and its runs' totals", async () => {
    const store = new FakeRunDataStore({ executions: [execution], containerRuns: [run] });

    await saveSummary(store, execution);

    expect(store.summaries.get(execution.executionId)).toEqual({
      summary: summariseExecution(execution, [run], { comparison: await store.comparisonOf("is-prime"), scores: [] }),
      totals: { runs: 1, clean: 1, withTokens: 0, withCost: 0 },
    });
  });

  test("doesn't throw when the store can't save it", async () => {
    const store = new FakeRunDataStore({ executions: [execution] });
    store.failure = new RunDataStoreError("test db", "unreachable");

    expect(await saveSummary(store, execution).then(() => "resolved")).toBe("resolved");
  });
});
