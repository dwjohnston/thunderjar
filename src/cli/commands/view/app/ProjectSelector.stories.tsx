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

// Stories for the project selector. Projects come from a fake data source, never the network.
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useArgs } from "storybook/preview-api";
import { DataSourceContext, type ViewDataSource } from "./dataSource.ts";
import { ProjectSelector } from "./ProjectSelector.tsx";

/** A data source of only `projects`, or one whose list fails with `error`. */
const projectsSource = (projects: string[], error?: string): ViewDataSource => ({
  listProjects: async () => {
    if (error !== undefined) throw new Error(error);
    return projects;
  },
  listExecutions: async () => ({ items: [], total: 0 }),
  listTasks: async () => [],
  getExecution: async (id) => {
    throw new Error(`No execution ${id} recorded.`);
  },
  getTask: async (task) => ({ task }),
  getTaskRuns: async (task) => ({ task, metrics: [], runs: [] }),
  getReply: async () => ({}),
});

type Args = { current?: string; projects: string[]; error?: string };

const meta: Meta<Args> = {
  title: "Viewer/ProjectSelector",
  // Picking a project sets the `current` arg rather than loading the page afresh.
  render: function Render({ current, projects, error }) {
    const [, updateArgs] = useArgs<Args>();
    return (
      <DataSourceContext value={projectsSource(projects, error)}>
        <ProjectSelector current={current} onSelect={(project) => updateArgs({ current: project })} />
      </DataSourceContext>
    );
  },
};
export default meta;

export const SeveralProjects: StoryObj<Args> = { args: { current: "shop", projects: ["allotment", "garden", "shop"] } };

export const NoneChosenYet: StoryObj<Args> = { args: { projects: ["allotment", "garden", "shop"] } };

export const NoProjectsYet: StoryObj<Args> = { args: { projects: [] } };

export const ListFails: StoryObj<Args> = { args: { projects: [], error: "Can't read runs.sqlite: file is not a database" } };
