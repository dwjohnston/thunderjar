// The presets of each reference page that has any, one page each, e.g. presets/harness-models: see
// ../[page].paths.ts.
import { PAGES } from "../[page].paths.ts";
import { hasPresets, presetsPage } from "../sectionPage.ts";

export default {
  paths() {
    return PAGES.filter(({ sections }) => hasPresets(sections)).map(({ page, title, sections }) => ({
      params: { page },
      content: presetsPage(title, sections),
    }));
  },
};
