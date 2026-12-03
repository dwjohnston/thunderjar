// The built-in instruments' docs, one each, split out of declareMeasurement's presets.
import data from "../../../../.vitepress/data.generated.json" with { type: "json" };
import type { DocsData } from "../../../../../scripts/docs-data.ts";

/** Each instrument's name, and its docs without its `## name` heading, options a level up. */
export function instrumentPages(): { name: string; markdown: string }[] {
  const { declarationPresets = {} } = data as DocsData;
  const all = declarationPresets["declareMeasurement"] ?? "";
  return all
    .split(/^## /m)
    .filter((part) => part.trim() !== "")
    .map((part) => {
      const newline = part.indexOf("\n");
      return { name: part.slice(0, newline).trim(), markdown: part.slice(newline + 1).trim().replace(/^### /gm, "## ") };
    });
}
