// A task's declarations, one page each: see ../[page].paths.ts.
import data from "../../../.vitepress/data.generated.json" with { type: "json" };
import type { DocsData } from "../../../../scripts/docs-data.ts";
import { sectionPage } from "../sectionPage.ts";

// The built-in instruments are documented as declareMeasurement's presets, in src/instruments.
const INSTRUMENTS_INTRO = `# Instruments

<AiPlaceholder />

A measurement names one of these as its \`instrument\`, with its \`config\`. Each returns a value for
a run; a metric turns that value into a score, a number or a boolean. See [Measurement](./measurement).
`;

const PAGES = [
  { page: "initial-prompt", title: "Initial prompt", sections: ["declareInitialPrompt"] },
  { page: "measurement", title: "Measurement", sections: ["declareMeasurement"] },
];

export default {
  paths() {
    const { declarationPresets = {} } = data as DocsData;
    return [
      ...PAGES.map(({ page, title, sections }) => ({ params: { page }, content: sectionPage(title, sections) })),
      { params: { page: "instruments" }, content: `${INSTRUMENTS_INTRO}\n${declarationPresets["declareMeasurement"] ?? ""}` },
    ];
  },
};
