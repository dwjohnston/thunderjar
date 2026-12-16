/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Model: claude-opus-5-5
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

// Stories for the viewer's components. Data comes from a fake data source, never the network.
import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ExecutionSummary } from "../view.ts";
import { useArgs } from "storybook/preview-api";
import { CleanRuns, Execution, RunName, Status, type Tab, Tabs, Tasks } from "./App.tsx";
import type { ContainerRunRecord, ExecutionRecord, RunScores, TaskComparison } from "../../../../store/runDataStore.ts";
import { containerRunId } from "../../../../execution/containerRunId.ts";
import { summariseExecution } from "../../../../execution/executionSummary.ts";
import { DataSourceContext, type ViewDataSource } from "./dataSource.ts";
import { countTasks } from "./tasks.ts";

const meta: Meta = { title: "Viewer" };
export default meta;

export const Statuses: StoryObj = {
  render: () => (
    <p>
      <Status status="complete" /> · <Status status="running" /> · <Status status="failed" />
    </p>
  ),
};

export const CleanRunTones: StoryObj = {
  render: () => (
    <p>
      <CleanRuns totals={{ runs: 5, clean: 5, withTokens: 0, withCost: 0 }} /> · <CleanRuns totals={{ runs: 5, clean: 3, withTokens: 0, withCost: 0 }} /> ·{" "}
      <CleanRuns totals={{ runs: 5, clean: 0, withTokens: 0, withCost: 0 }} /> · <CleanRuns totals={{ runs: 0, withTokens: 0, withCost: 0 }} />
    </p>
  ),
};

export const TabBar: StoryObj<typeof Tabs> = {
  // Clicking a tab sets the `active` arg rather than following its link, which would only change the iframe's hash.
  render: function Render(args) {
    const [, updateArgs] = useArgs<{ active: Tab }>();
    return <Tabs {...args} onSelect={(active) => updateArgs({ active })} />;
  },
  args: { active: "tasks" },
  argTypes: { active: { control: "inline-radio", options: ["executions", "tasks"] } },
};

const execution = (executionId: string, task: string, status: ExecutionSummary["status"], clean: number): ExecutionSummary => ({
  executionId,
  testCase: "compare-models",
  task,
  startedAt: "2026-11-30T09:15:00.000Z",
  finishedAt: "2026-11-30T09:42:00.000Z",
  status,
  matrix: { shape: [1, 1, 1, 1, 2], permutations: 2, iterations: 3 },
  totals: { runs: 6, clean, withTokens: 0, withCost: 0 },
});

/** A data source with a few executions, and a description for one task. */
const executions = [
  execution("01JDA0001", "write-a-todo-app", "complete", 6),
  execution("01JDA0002", "write-a-todo-app", "failed", 2),
  execution("01JDA0003", "fix-the-login-bug", "running", 0),
];

const fakeSource: ViewDataSource = {
  listProjects: async () => ["shop"],
  listExecutions: async ({ offset, limit, task }) => {
    const matching = executions.filter((e) => task === undefined || e.task === task);
    return { items: matching.slice(offset, offset + limit), total: matching.length };
  },
  listTasks: async () => countTasks(executions),
  getExecution: async (id) => {
    throw new Error(`No execution ${id} in this story`);
  },
  getTask: async (task) => (task === "write-a-todo-app" ? { task, description: "Build a small todo list app with add, done and delete." } : { task }),
  getTaskRuns: async (task) => ({ task, metrics: [], runs: [] }),
  getReply: async () => ({}),
};

export const TasksPage: StoryObj<typeof Tasks> = {
  render: (args) => (
    <DataSourceContext.Provider value={fakeSource}>
      <main>
        <Tasks {...args} />
      </main>
    </DataSourceContext.Provider>
  ),
  args: { query: "view=detailed&open=write-a-todo-app" },
};

export const RunMarks: StoryObj = {
  render: () => (
    <table>
      <tbody>
        <tr><td><RunName name="1-1" marks={{ outdated: false, purged: false }} /></td><td className="muted">compared</td></tr>
        <tr><td><RunName name="1-2" marks={{ outdated: true, purged: false }} /></td><td className="muted">outdated: scored under another metrics hash</td></tr>
        <tr><td><RunName name="1-3" marks={{ outdated: false, purged: true }} /></td><td className="muted">purged, still compared</td></tr>
        <tr><td><RunName name="1-4" marks={{ outdated: true, purged: true }} /></td><td className="muted">purged and outdated: can't be remeasured</td></tr>
        <tr><td><RunName name="1-5" marks={{ outdated: false, purged: false, olderCollectors: { collectorsVersion: 1, highest: 2 } }} /></td><td className="muted">measured with older collectors</td></tr>
      </tbody>
    </table>
  ),
};

/** An execution of the chores task: 1 permutation of 5 iterations, each showing a different state. */
const choresExecution: ExecutionRecord = {
  executionId: "01JDB0001",
  testCase: "chores",
  task: "chores",
  startedAt: "2026-11-30T09:15:00.000Z",
  finishedAt: "2026-11-30T09:42:00.000Z",
  status: "complete",
  matrix: { shape: [1, 1, 1, 1, 1], permutations: 1, iterations: 5 },
};

const parameter = (name: string) => ({ name, parameterHash: "a".repeat(64) });

const choresRun = (iteration: number, rest: Partial<ContainerRunRecord> = {}, collectorsVersion = 2): ContainerRunRecord => ({
  executionId: choresExecution.executionId,
  testCase: "chores",
  task: "chores",
  permutation: 1,
  permutationHash: "1".repeat(64),
  iteration,
  postrunImage: `postrun-${iteration}`,
  ranAt: "2026-11-30T09:15:00.000Z",
  parameters: { baseImage: parameter("node20"), codeState: parameter("tidy-house"), promptSet: parameter("polite"), harnessModel: parameter("claude-code/opus"), initialPrompt: parameter("do-the-dishes") },
  harnessModel: { harness: "claude-code", version: "2.1.0", modelId: "opus" },
  execution: { startedAt: 0, finishedAt: 60_000 + iteration * 5_000, exitCode: 0 },
  harnessResult: "{}",
  tokenCosts: { outcome: "collected", models: [{ model: "opus", inputTokens: 1000 * iteration, outputTokens: 300, cacheCreationTokens: 0, cacheReadTokens: 0, costUsd: 0.02 * iteration, costBasis: "list" }] },
  result: { dishes: { instrument: "shell", contentHash: "c", measuredAt: "2026-11-30T09:43:00.000Z", outcome: { outcome: "measured", data: { exitCode: 0 } }, collectorsVersion } },
  ...rest,
});

const PURGED = { purgedAt: "2026-12-01T00:00:00.000Z", from: "both" as const, reason: "freeing space" };
const choresRuns = [
  choresRun(1),
  choresRun(2, {}, 1), // older collectors
  choresRun(3, { postrunPurge: PURGED }), // purged, still compared
  choresRun(4), // outdated
  choresRun(5, { postrunPurge: PURGED }), // purged and outdated
];

const choresScores = (run: ContainerRunRecord, metricsHash: string, washed: number): RunScores => ({
  containerRunId: containerRunId(run),
  pass: 1,
  metricsHash,
  scoredAt: "2026-12-01T00:00:00.000Z",
  values: [{ measurement: "dishes", metric: "washed", metricHash: "w", outcome: "scored", value: washed }],
});

const choresComparison: TaskComparison = {
  task: "chores",
  description: "Wash the dishes.",
  groups: [
    { metricsHash: "a1b2c3d4e5", latestExecutionId: choresExecution.executionId, runs: 3 },
    { metricsHash: "f6e5d4c3b2", latestExecutionId: "01JDA0001", runs: 12 },
  ],
  shown: "a1b2c3d4e5",
  metrics: [{ task: "chores", measurement: "dishes", metric: "washed", metricHash: "w", measurementHash: "c", stat: "rate", better: "higher", scoreSource: "<default score>" }],
  collectorsVersions: { "claude-code": 2 },
};

const choresSource: ViewDataSource = {
  ...fakeSource,
  getExecution: async () => {
    const [a, b, c, d, e] = choresRuns as [ContainerRunRecord, ContainerRunRecord, ContainerRunRecord, ContainerRunRecord, ContainerRunRecord];
    const scores = [choresScores(a, "a1b2c3d4e5", 1), choresScores(b, "a1b2c3d4e5", 0), choresScores(c, "a1b2c3d4e5", 1), choresScores(d, "f6e5d4c3b2", 1), choresScores(e, "f6e5d4c3b2", 0)];
    return { summary: summariseExecution(choresExecution, choresRuns, { comparison: choresComparison, scores }), containerRuns: choresRuns };
  },
};

/** Expand the permutation to see each run: outdated ones have blank metrics, purged ones a badge, older collectors an asterisk. */
export const OutdatedPurgedAndOlderCollectors: StoryObj = {
  render: () => (
    <DataSourceContext.Provider value={choresSource}>
      <main>
        <Execution id={choresExecution.executionId} />
      </main>
    </DataSourceContext.Provider>
  ),
};
