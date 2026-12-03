// A reference page made of some sections of the declaration reference, e.g. `declareBaseImage`.
import data from "../../.vitepress/data.generated.json" with { type: "json" };
import type { DocsData } from "../../../scripts/docs-data.ts";

/** Where a page's helpers are, if its sections have any: helpers/<page>. */
export const helpersLink = (page: string) => `/configuration/reference/helpers/${page}`;

/** Whether any of `sections` has helpers. */
export function hasHelpers(sections: string[]): boolean {
  const { declarationHelpers = {} } = data as DocsData;
  return sections.some((name) => declarationHelpers[name] !== undefined);
}

/** A page of `sections`, linking to its helpers' page, if it has one. */
export function sectionPage(title: string, sections: string[], page?: string): string {
  const { declarationSections = {} } = data as DocsData;
  const helpers = page !== undefined && hasHelpers(sections) ? [`See also: [${title} helpers](${helpersLink(page)}).`, ""] : [];
  return [`# ${title}`, "", "<AiPlaceholder />", "", ...helpers, ...sections.map((name) => declarationSections[name] ?? "")].join("\n");
}

/** A page of the helpers of `sections`. */
export function helpersPage(title: string, sections: string[]): string {
  const { declarationHelpers = {} } = data as DocsData;
  return [`# ${title} helpers`, "", "<AiPlaceholder />", "", ...sections.map((name) => declarationHelpers[name] ?? "")].join("\n");
}
