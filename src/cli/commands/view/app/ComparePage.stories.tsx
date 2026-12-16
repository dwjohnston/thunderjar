/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

// Stories for the comparison page, on made-up runs from a fake data source. Each link is made as
// the groupings page makes it, from groupings of the sample.
import type { Meta, StoryObj } from "@storybook/react-vite";
import { ComparePage } from "./ComparePage.tsx";
import { DataSourceContext } from "./dataSource.ts";
import { compareHash, type Grouping, groupingsOf } from "./groupings.ts";
import { sampleTaskRuns, sampleTaskSource } from "./sampleTaskRuns.ts";
import type { TaskRuns } from "./taskRuns.ts";

const meta: Meta = { title: "Task page/Comparison" };
export default meta;

/** The comparison of the sample's groupings that `chosen` picks, from a fake source of `data`. */
function page(data: TaskRuns, chosen: (g: Grouping) => boolean, options: { view?: "dots" | "table" } = {}) {
  const groupings = groupingsOf(data.runs, []).filter(chosen);
  const query = compareHash(data.task, groupings, options).split("?")[1]!;
  return (
    <DataSourceContext.Provider value={sampleTaskSource(data)}>
      <main>
        <ComparePage task={data.task} query={query} />
      </main>
    </DataSourceContext.Provider>
  );
}

const withGaps = sampleTaskRuns();
const complete = sampleTaskRuns({ gaps: false });

/** Opus on the first code state and prompt: only the prompt set differs. */
const promptSetsOnOpus = (g: Grouping) =>
  g.variants.harnessModel[0]!.modelId === "claude-opus" && g.variants.codeState[0]!.name === "before-is-prime" && g.variants.initialPrompt[0]!.hash.startsWith("1f");

export const OneParameterDiffers: StoryObj = { render: () => page(complete, promptSetsOnOpus) };

export const SeveralParametersDiffer: StoryObj = { render: () => page(complete, () => true) };

export const MeasurementsMissingOnSomeRuns: StoryObj = { render: () => page(withGaps, () => true) };

/** Time, tokens and cost opened: it starts collapsed. */
export const TimeAndCostOpen: StoryObj = {
  render: () => page(complete, promptSetsOnOpus),
  play: async ({ canvasElement }) => {
    for (;;) {
      const details = canvasElement.querySelector<HTMLDetailsElement>("details.collapsible");
      if (details) return void (details.open = true);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  },
};

/** The table view: Table is filled in the Dots and Table switch. */
export const AsATable: StoryObj = { render: () => page(withGaps, () => true, { view: "table" }) };

export const OneGrouping: StoryObj = { render: () => page(complete, (g) => g.runs.length > 5 && g.variants.promptSet[0]!.name === "none" && g.variants.codeState[0]!.name === "before-is-prime" && g.variants.harnessModel[0]!.modelId === "claude-opus") };

export const ALinkThatNamesNothing: StoryObj = {
  render: () => (
    <DataSourceContext.Provider value={sampleTaskSource(complete)}>
      <main>
        <ComparePage task="is-prime" query="g=promptSet:gone@ffff&g=promptSet:none@e3" />
      </main>
    </DataSourceContext.Provider>
  ),
};
