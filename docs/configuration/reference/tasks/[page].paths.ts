// A task's declarations, one page each: see ../[page].paths.ts.
import { sectionPage } from "../sectionPage.ts";
import { instrumentPages } from "./instruments/instrumentPages.ts";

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

/** A row per instrument: a link to its page, and the first sentence of its docs. */
const instrumentList = () =>
  [
    "| Instrument | Description |",
    "| --- | --- |",
    ...instrumentPages().map(
      ({ name, markdown }) =>
        `| [\`${name}\`](./instruments/${name}) | ${(markdown.split(/(?<!\be\.g\.|\bi\.e\.)(?<=\.)\s/)[0] ?? "").replace(/\s+/g, " ").replace(/\|/g, "\\|")} |`,
    ),
  ].join("\n");

export default {
  paths() {
    return [
      ...PAGES.map(({ page, title, sections }) => ({ params: { page }, content: sectionPage(title, sections) })),
      { params: { page: "instruments" }, content: `${INSTRUMENTS_INTRO}\n${instrumentList()}` },
    ];
  },
};
