// A reference page made of some sections of the declaration reference, e.g. `declareBaseImage`.
import data from "../../.vitepress/data.generated.json" with { type: "json" };
import type { DocsData } from "../../../scripts/docs-data.ts";

/** Where a page's presets are, if its sections have any: presets/<page>. */
export const presetsLink = (page: string) => `/configuration/reference/presets/${page}`;

/** Whether any of `sections` has presets. */
export function hasPresets(sections: string[]): boolean {
  const { declarationPresets = {} } = data as DocsData;
  return sections.some((name) => declarationPresets[name] !== undefined);
}

/** A page of `sections`, linking to its presets' page, if it has one. */
export function sectionPage(title: string, sections: string[], page?: string): string {
  const { declarationSections = {} } = data as DocsData;
  const presets = page !== undefined && hasPresets(sections) ? [`See also: [${title} presets](${presetsLink(page)}).`, ""] : [];
  return [`# ${title}`, "", "<AiPlaceholder />", "", ...presets, ...sections.map((name) => declarationSections[name] ?? "")].join("\n");
}

/** A page of the presets of `sections`. */
export function presetsPage(title: string, sections: string[]): string {
  const { declarationPresets = {} } = data as DocsData;
  return [`# ${title} presets`, "", "<AiPlaceholder />", "", ...sections.map((name) => declarationPresets[name] ?? "")].join("\n");
}
