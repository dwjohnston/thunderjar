// The declaration reference, built from the `@docs` comments in src/domain/declarations.ts.
// To change it, change those comments: see scripts/docgen.ts for the tags. `bun run docs:data`
// renders it into .vitepress/data.generated.json: see the note in .vitepress/config.ts.
import { sectionPage } from "./sectionPage.ts";

// One page per kind of parameter, each with the sections of the reference that declare it. Tasks'
// pages are in tasks/.
export const PAGES: { page: string; title: string; sections: string[] }[] = [
  { page: "shared-options", title: "Shared parameter options", sections: ["Shared parameter options"] },
  { page: "base-image", title: "Base image", sections: ["declareBaseImage"] },
  { page: "code-state", title: "Code state", sections: ["declareCodeState"] },
  { page: "prompt-set", title: "Prompt set", sections: ["declarePromptSet"] },
  { page: "harness-models", title: "Harness models", sections: ["declareHarness"] },
  { page: "test-case", title: "Test case", sections: ["declareTestCase"] },
  { page: "config", title: "thunderjar.config.ts", sections: ["declareConfig"] },
  { page: "fragment-helpers", title: "Fragment helpers", sections: ["Fragment helpers"] },
];

export default {
  paths() {
    return PAGES.map(({ page, title, sections }) => ({
      params: { page },
      content: sectionPage(title, sections, page),
    }));
  },
};
