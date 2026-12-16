/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

// Stories for a task's groupings page, on made-up runs from a fake data source.
import type { Meta, StoryObj } from "@storybook/react-vite";
import { DataSourceContext } from "./dataSource.ts";
import { mergesAsItems, taskHash, variantsOf } from "./groupings.ts";
import { sampleTaskRuns, sampleTaskSource } from "./sampleTaskRuns.ts";
import { FilterPopover, RunDetail, TaskPage, VariantsPopover } from "./TaskPage.tsx";

/** Polls until `find` returns an element: the page loads its runs from the data source first. */
async function waitFor<T>(find: () => T | null): Promise<T> {
  for (;;) {
    const found = find();
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

const meta: Meta = { title: "Task page/Groupings" };
export default meta;

const data = sampleTaskRuns();

/** The query that treats the two hashes of agents-md as the same. */
const agentsMdMerged = taskHash(data.task, mergesAsItems(data.runs, [{ axis: "promptSet", keys: variantsOf(data.runs, "promptSet").filter((v) => v.name === "agents-md").map((v) => v.key) }])).split("?")[1]!;

const page = (query: string, source = sampleTaskSource(data)) => (
  <DataSourceContext.Provider value={source}>
    <main>
      <TaskPage task="is-prime" query={query} />
    </main>
  </DataSourceContext.Provider>
);

export const Groupings: StoryObj = { render: () => page("") };

/** The first grouping expanded: each container run's Details, time and full ID line up in columns. */
export const ContainerRuns: StoryObj = {
  render: () => page(""),
  play: async ({ canvasElement }) => {
    const expand = await waitFor(() => canvasElement.querySelector<HTMLButtonElement>("button.expand"));
    expand.click();
  },
};

/** Sorted by prompt set, A to Z, from the `sort` in the URL: the arrow marks the column. */
export const SortedByPromptSet: StoryObj = { render: () => page("sort=promptSet:asc") };

/** One grouping ticked: the header's checkbox shows some, not all, are ticked. */
export const SomeGroupingsTicked: StoryObj = {
  render: () => page(""),
  play: async ({ canvasElement }) => {
    const box = await waitFor(() => canvasElement.querySelector<HTMLInputElement>('input[aria-label="Tick grouping"]'));
    box.click();
  },
};

/** One prompt set left out by the filter in the URL: its groupings and their runs are gone. */
export const Filtered: StoryObj = {
  render: () => page(taskHash(data.task, [], undefined, [{ axis: "promptSet", items: variantsOf(data.runs, "promptSet").filter((v) => v.name === "agents-md") }]).split("?")[1]!),
};

/** The filter popover of the prompt set, one value unticked. */
export const FilterPopoverOpen: StoryObj = {
  render: () => (
    <FilterPopover
      axis="promptSet"
      runs={data.runs}
      hidden={[variantsOf(data.runs, "promptSet")[0]!.key]}
      style={{ position: "static" }}
      onChange={() => {}}
      onClose={() => {}}
    />
  ),
};

/** 30 prompt sets: the list scrolls, Select all and Close stay at the top. */
const manyPromptSets = Array.from({ length: 30 }, (_, i) => ({
  ...data.runs[0]!,
  containerRunId: `many-${i}`,
  parameters: { ...data.runs[0]!.parameters, promptSet: { name: `prompt-set-${String(i + 1).padStart(2, "0")}`, hash: String(i).padStart(2, "0").repeat(32) } },
}));

export const FilterPopoverWithManyValues: StoryObj = {
  render: () => <FilterPopover axis="promptSet" runs={manyPromptSets} hidden={[]} style={{ position: "static" }} onChange={() => {}} onClose={() => {}} />,
};

export const PoolingPopoverWithManyValues: StoryObj = {
  render: () => <VariantsPopover axis="promptSet" runs={manyPromptSets} merges={[]} style={{ position: "static" }} onMerges={() => {}} onClose={() => {}} />,
};

export const WithHashesTreatedAsTheSame: StoryObj = { render: () => page(agentsMdMerged) };

export const NoRuns: StoryObj = { render: () => page("", sampleTaskSource({ task: "is-prime", metrics: [], runs: [] })) };

export const Variants: StoryObj = {
  render: () => <VariantsPopover axis="promptSet" runs={data.runs} merges={[]} style={{ position: "static" }} onMerges={() => {}} onClose={() => {}} />,
};

/** Every variant ticked with Select all, which then reads Unselect all. */
export const VariantsAllSelected: StoryObj = {
  render: Variants.render,
  play: async ({ canvasElement }) => {
    [...canvasElement.querySelectorAll<HTMLButtonElement>("button.link")].find((b) => b.textContent === "Select all")?.click();
  },
};

export const RunDetails: StoryObj = {
  render: () => (
    <DataSourceContext.Provider value={sampleTaskSource(data)}>
      <RunDetail run={data.runs[0]!} onClose={() => {}} />
    </DataSourceContext.Provider>
  ),
};

export const RunWithoutAReply: StoryObj = {
  render: () => (
    <DataSourceContext.Provider value={{ ...sampleTaskSource(data), getReply: async () => ({ reply: { outcome: "unavailable", reason: "the harness left no result file" } }) }}>
      <RunDetail run={data.runs[1]!} onClose={() => {}} />
    </DataSourceContext.Provider>
  ),
};
