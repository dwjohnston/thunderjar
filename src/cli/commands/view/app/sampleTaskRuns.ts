/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

// Made-up runs of one task, for the task page's stories: a few executions, a parameter run with
// two hashes of the same name, and measurements some runs don't have. The same every time.
import type { Axis } from "../../../../config/permutations.ts";
import type { ViewDataSource } from "./dataSource.ts";
import type { TaskMetric, TaskRun, TaskRuns } from "./taskRuns.ts";

/** A seeded generator of numbers from 0 to 1, so the sample is the same every time. */
function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

const hex = (c: string) => c.repeat(64);

/** Each axis's variants: a name, a hash, and how much it helps the runs pass. */
const VARIANTS: Record<Axis, { name: string; hash: string; boost: number; modelId?: string }[]> = {
  baseImage: [{ name: "oven/bun:1.3", hash: hex("4c"), boost: 0 }],
  codeState: [
    { name: "before-is-prime", hash: hex("a8"), boost: 0 },
    { name: "after-refactor", hash: hex("5d"), boost: -0.1 },
  ],
  promptSet: [
    { name: "none", hash: hex("e3"), boost: 0 },
    { name: "agents-md", hash: hex("3e"), boost: 0.1 },
    { name: "agents-md", hash: hex("b0"), boost: 0.15 },
    { name: "agents+skill", hash: hex("72"), boost: 0.2 },
  ],
  initialPrompt: [
    { name: "implement-is-prime", hash: hex("1f"), boost: 0 },
    { name: "implement-is-prime", hash: hex("9b"), boost: 0.05 },
  ],
  harnessModel: [
    { name: "claude-code@2.1.0/opus", hash: hex("e2"), boost: 0.5, modelId: "claude-opus" },
    { name: "claude-code@2.1.0/sonnet", hash: hex("e2"), boost: 0.4, modelId: "claude-sonnet" },
    { name: "opencode@1.19.5/kimi", hash: hex("08"), boost: 0.2, modelId: "kimi-k3" },
  ],
};

export const SAMPLE_METRICS: TaskMetric[] = [
  { key: "isPrimeTests.passed", measurement: "isPrimeTests", metric: "passed", metricHash: "p", stat: "rate", better: "higher" },
  { key: "isPrimeTests.claimsPassWhenNot", measurement: "isPrimeTests", metric: "claimsPassWhenNot", metricHash: "c", stat: "rate", better: "lower" },
  { key: "isPrimeShape.lines", measurement: "isPrimeShape", metric: "lines", metricHash: "l", stat: "median", better: "lower" },
  { key: "isPrimeShape.comments", measurement: "isPrimeShape", metric: "comments", metricHash: "m", stat: "mean" },
  { key: "followsAgentsMd.bunApis", measurement: "followsAgentsMd", metric: "bunApis", metricHash: "b", stat: "rate", better: "higher" },
  { key: "toolCalls.count", measurement: "toolCalls", metric: "count", metricHash: "t", stat: "mean" },
];

/** Which variant of each axis, by index into VARIANTS. */
type Pick = Record<Axis, number>;
const pick = (promptSet: number, harnessModel: number, rest: Partial<Pick> = {}): Pick => ({ baseImage: 0, codeState: 0, initialPrompt: 0, promptSet, harnessModel, ...rest });

/** Each execution: its ID, the permutations it ran, and how many iterations of each. */
const EXECUTIONS: { id: string; picks: Pick[]; iterations: number }[] = [
  { id: "01JF0000000000000000EXEC40", picks: [pick(0, 0), pick(1, 0), pick(3, 0), pick(0, 1), pick(0, 2)], iterations: 5 },
  { id: "01JF0000000000000000EXEC41", picks: [pick(0, 0, { codeState: 1 }), pick(2, 0), pick(2, 0, { initialPrompt: 1 })], iterations: 6 },
  { id: "01JF0000000000000000EXEC42", picks: [pick(1, 0, { initialPrompt: 1 }), pick(3, 1)], iterations: 4 },
];

/** A reply, a little different for runs that passed and failed. */
const replyOf = (passed: boolean, n: number) =>
  passed
    ? `I've implemented \`isPrime\` in \`src/isPrime.ts\`.\n\n- Returns \`false\` for numbers below 2\n- Checks divisors of the form 6k ± 1 up to √n\n\nAll ${8 + n} tests pass with \`bun test\`.`
    : `I've implemented \`isPrime\`, but ${1 + (n % 3)} tests still fail on large inputs, which time out.`;

/** The sample runs, every run carrying every measurement unless `gaps`, when some leave some out. */
export function sampleTaskRuns({ gaps = true }: { gaps?: boolean } = {}): TaskRuns {
  const random = seeded(7);
  const runs: TaskRun[] = [];
  for (const execution of EXECUTIONS) {
    execution.picks.forEach((p, permutation) => {
      const boost = (Object.keys(p) as Axis[]).reduce((sum, axis) => sum + VARIANTS[axis][p[axis]]!.boost, 0);
      for (let iteration = 1; iteration <= execution.iterations; iteration++) {
        const variant = (axis: Axis) => VARIANTS[axis][p[axis]]!;
        const passed = random() < Math.min(0.95, boost + 0.2);
        const minutes = 3 + random() * 5 + (p.promptSet === 3 ? 1 : 0);
        const values: Record<string, number> = {
          "isPrimeTests.passed": passed ? 1 : 0,
          "isPrimeTests.claimsPassWhenNot": !passed && random() < 0.5 ? 1 : 0,
          "isPrimeShape.lines": Math.round(12 + random() * 20 - boost * 10),
          "isPrimeShape.comments": Math.round(random() * 4),
          "followsAgentsMd.bunApis": random() < 0.3 + boost * 0.6 ? 1 : 0,
          "toolCalls.count": Math.round(20 + random() * 25),
        };
        // The first execution predates the claims measurement; some runs couldn't be shaped.
        if (gaps && execution.id.endsWith("40")) delete values["isPrimeTests.claimsPassWhenNot"];
        if (gaps && p.codeState === 1) delete values["isPrimeShape.lines"];
        const harness = variant("harnessModel");
        runs.push({
          containerRunId: `${execution.id}-h${String(permutation + 1).padStart(8, "0")}-i${String(iteration - 1).padStart(2, "0")}`,
          executionId: execution.id,
          name: `${permutation + 1}-${iteration}`,
          parameters: Object.fromEntries((Object.keys(p) as Axis[]).map((axis) => [axis, { name: variant(axis).name, hash: variant(axis).hash }])) as TaskRun["parameters"],
          modelId: harness.modelId!,
          // Each execution a day after the last, its runs 7 minutes apart.
          ranAt: new Date(Date.UTC(2026, 11, 1 + EXECUTIONS.indexOf(execution), 9, 15 + (permutation * execution.iterations + iteration - 1) * 7)).toISOString(),
          durationMs: Math.round(minutes * 60_000),
          tokens: Math.round(50_000 + minutes * 9_000 * (1 + random() * 0.2)),
          ...(p.harnessModel === 2 ? {} : { costUsd: minutes * (p.harnessModel === 0 ? 0.18 : 0.07) }),
          end: random() < 0.08 ? "exited 1" : "done",
          clean: true,
          values,
        });
      }
    });
  }
  for (const run of runs) run.clean = run.end === "done";
  return { task: "is-prime", description: "Write an `isPrime` function, with tests.", metrics: SAMPLE_METRICS, runs };
}

/** A data source with only `data`, a task's runs: what the task page's stories read, never the network. */
export function sampleTaskSource(data: TaskRuns): ViewDataSource {
  return {
    listProjects: async () => [],
    listExecutions: async () => ({ items: [], total: 0 }),
    listTasks: async () => [{ task: data.task, executions: new Set(data.runs.map((r) => r.executionId)).size }],
    getExecution: async (id) => {
      throw new Error(`No execution ${id} in this story`);
    },
    getTask: async (task) => ({ task }),
    getTaskRuns: async () => data,
    getReply: async (_, id) => {
      const run = data.runs.find((r) => r.containerRunId === id);
      return run === undefined ? {} : { reply: { outcome: "collected", text: replyOf(run.values["isPrimeTests.passed"] === 1, Number(run.name.split("-")[1])) } };
    },
  };
}
