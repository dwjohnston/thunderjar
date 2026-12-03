// The helpers of each reference page that has any, one page each, e.g. helpers/harness-models: see
// ../[page].paths.ts.
import { PAGES } from "../[page].paths.ts";
import { hasHelpers, helpersPage } from "../sectionPage.ts";

export default {
  paths() {
    return PAGES.filter(({ sections }) => hasHelpers(sections)).map(({ page, title, sections }) => ({
      params: { page },
      content: helpersPage(title, sections),
    }));
  },
};
