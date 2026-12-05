// Sample records for the store's tests: one of each shape a record can have, including those
// recorded before fields existed.
import type { ContainerRunRecord, ExecutionRecord } from "../RunDataStore.ts";

const EXECUTION_ID = "01KAAAAAAAAAAAAAAAAAAAAAAA";

export const richExecutions: ExecutionRecord[] = [
  {
    executionId: EXECUTION_ID,
    testCase: "two-harnesses",
    task: "is-prime",
    startedAt: "2026-11-01T02:00:00.000Z",
    finishedAt: "2026-11-01T02:01:00.000Z",
    status: "complete",
    matrix: { shape: [1, 1, 1, 2, 1], permutations: 2, iterations: 1 },
    overrides: { iterations: 1 },
  },
  {
    executionId: "01KBBBBBBBBBBBBBBBBBBBBBBB",
    testCase: "wait",
    task: "wait",
    startedAt: "2026-11-02T02:00:00.000Z",
    status: "running",
    matrix: { shape: [1, 1, 1, 1, 1], permutations: 1, iterations: 3 },
  },
];

const plain: ContainerRunRecord = {
  executionId: EXECUTION_ID,
  testCase: "two-harnesses",
  task: "is-prime",
  permutation: 1,
  permutationHash: "1".repeat(64),
  iteration: 1,
  postrunImage: "thunderjar-postrun:a-1-1",
  ranAt: "2026-11-01T02:00:00.000Z",
  parameters: {
    baseImage: { name: "node20", parameterHash: "a".repeat(64) },
    codeState: { name: "baseline", parameterHash: "b".repeat(64), resolved: { commit: "abc123", files: ["a.ts", 2, true, null] } },
    promptSet: { name: "snerk", parameterHash: "c".repeat(64), resolved: null },
    harnessModel: { name: "alpha@1.0.0/small", parameterHash: "d".repeat(64), resolved: "plain string" },
    initialPrompt: { name: "plain", parameterHash: "e".repeat(64) },
  },
  harnessModel: { harness: "alpha", version: "1.0.0", modelId: "small-001" },
  env: { MODE: "fast" },
  secretEnv: ["TOKEN"],
  harnessEnv: ["ANTHROPIC_API_KEY"],
  execution: { startedAt: 1793498400000, finishedAt: 1793498400250, exitCode: 0, timedOut: false, timeoutSeconds: 600 },
  harnessResult: '{"model":"small-001"}\n',
  harnessStderr: "warning: something\n",
  reply: { outcome: "collected", text: "Done." },
  tokenCosts: {
    outcome: "collected",
    apiDurationMs: 1200,
    models: [
      { model: "small-001", inputTokens: 10, outputTokens: 5, cacheCreationTokens: 1, cacheReadTokens: 2, costUsd: 0.5, costBasis: "list" },
      { model: "big-002", inputTokens: 3, outputTokens: 4, cacheCreationTokens: 0, cacheReadTokens: 0 },
    ],
  },
  sessionId: "session-1",
  result: {
    tests: { instrument: "shell", contentHash: "f".repeat(64), measuredAt: "2026-11-01T02:02:00.000Z", outcome: { outcome: "measured", data: { exitCode: 0, stdout: "ok" } } },
    skippedOne: { instrument: "grep", contentHash: "9".repeat(64), measuredAt: "2026-11-01T02:02:00.000Z", outcome: { outcome: "skipped", reason: "no postrun image" } },
    skippedBare: { instrument: "grep", contentHash: "9".repeat(64), measuredAt: "2026-11-01T02:02:00.000Z", outcome: { outcome: "skipped" } },
    broken: { instrument: "grep", contentHash: "8".repeat(64), measuredAt: "2026-11-01T02:02:00.000Z", outcome: { outcome: "erroredWhileMeasuring", error: { message: "boom" } } },
  },
  secretsFound: [{ name: "TOKEN", files: 1, paths: ["/home/a.txt"] }],
};

const measure = (data: number, at: string) => ({ instrument: "shell", contentHash: "f".repeat(64), measuredAt: at, outcome: { outcome: "measured" as const, data } });

export const richRuns = {
  plain,
  remeasured: {
    ...plain,
    iteration: 2,
    // Its latest pass read its harness's collectors at version 2.
    result: { tests: { ...measure(3, "2026-11-03T00:00:00.000Z"), collectorsVersion: 2 }, todos: { ...measure(0, "2026-11-03T00:00:00.000Z"), collectorsVersion: 2 } },
    earlierResults: [{ tests: measure(1, "2026-11-01T00:00:00.000Z") }, { tests: measure(2, "2026-11-02T00:00:00.000Z") }],
  },
  timedOut: {
    ...plain,
    iteration: 3,
    execution: { startedAt: 1, finishedAt: 2, exitCode: null, timedOut: true, timeoutSeconds: 60 },
    tokenCosts: { outcome: "unavailable", reason: "absent" },
    harnessStderr: null,
    reply: { outcome: "unavailable", reason: "no result file" },
  },
  failedToStart: {
    ...plain,
    iteration: 4,
    execution: { startedAt: 1, finishedAt: 2, exitCode: null, timedOut: false, timeoutSeconds: 60, failedToStart: "no such image" },
    harnessResult: null,
    harnessStderr: null,
    result: {},
    secretSearchFailed: "no postrun image",
    secretsFound: undefined,
  },
  abandonedBeforeStart: {
    ...plain,
    iteration: 5,
    execution: { startedAt: 1, finishedAt: 2, exitCode: null, abandoned: "beforeStart" },
    harnessResult: null,
    result: {},
  },
  abandonedRunning: {
    ...plain,
    iteration: 6,
    execution: { startedAt: 1, finishedAt: 2, exitCode: null, abandoned: "running", timedOut: false },
    result: {},
  },
  severalTurns: {
    ...plain,
    permutation: 2,
    permutationHash: "2".repeat(64),
    harnessModel: { harness: "beta", version: "2.0.0", modelId: "big-002" },
    execution: {
      startedAt: 10,
      finishedAt: 40,
      exitCode: 0,
      turns: [
        { startedAt: 10, finishedAt: 20, exitCode: 0 },
        { startedAt: 25, finishedAt: 40, exitCode: 0 },
      ],
    },
    turns: [
      { harnessResult: "first", harnessStderr: "", reply: { outcome: "collected", text: "one" } },
      { harnessResult: "second", harnessStderr: "err", reply: { outcome: "collected", text: "two" } },
    ],
    harnessResult: "second",
    harnessStderr: "err",
    reply: { outcome: "collected", text: "two" },
  },
  purged: { ...plain, iteration: 7, postrunPurge: { purgedAt: "2026-11-19T09:00:00.000Z", from: "both", reason: "held leaked keys" } },
  // Recorded before most optional fields existed. Its own permutation, as a permutation's runs share its harness model.
  old: {
    executionId: EXECUTION_ID,
    testCase: "two-harnesses",
    task: "is-prime",
    permutation: 3,
    permutationHash: "3".repeat(64),
    iteration: 1,
    postrunImage: "thunderjar-postrun:a-1-8",
    ranAt: "2026-11-01T02:00:00.000Z",
    parameters: plain.parameters,
    harnessModel: { harness: "alpha", version: "1.0.0", modelId: "small-001", model: "alpha@1.0.0/small" },
    execution: { startedAt: 1, finishedAt: 2, exitCode: 0 },
    harnessResult: "{}",
    result: {},
  },
} satisfies Record<string, ContainerRunRecord>;

// `secretsFound: undefined` above only drops plain's; a record never holds an undefined key.
delete (richRuns.failedToStart as Partial<ContainerRunRecord>).secretsFound;
