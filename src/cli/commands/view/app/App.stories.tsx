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
import { CleanRuns, Status, type Tab, Tabs, Tasks } from "./App.tsx";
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
  listExecutions: async ({ offset, limit, task }) => {
    const matching = executions.filter((e) => task === undefined || e.task === task);
    return { items: matching.slice(offset, offset + limit), total: matching.length };
  },
  listTasks: async () => countTasks(executions),
  getExecution: async (id) => {
    throw new Error(`No execution ${id} in this story`);
  },
  getTask: async (task) => (task === "write-a-todo-app" ? { task, description: "Build a small todo list app with add, done and delete." } : { task }),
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
