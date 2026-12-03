// Builds the configuration reference from the `@docs` comments in a source file, the way Astro
// builds its configuration reference: https://github.com/withastro/docs/blob/main/scripts/docgen.mjs
//
// Only comments tagged `@docs` are read. Each is a heading (`@kind heading`), which starts a
// section, a preset (`@kind preset`), which returns a declaration and is listed under its section's
// Presets, or an option, which belongs to the heading or preset before it. The tags:
//
//   @name         the heading, preset or option's name
//   @kind heading this comment starts a section
//   @kind preset  this comment documents a preset, in the file that defines it
//   @section      a preset's section: the heading it's listed under, e.g. `declareCodeState`
//   @file         the file a section's declaration lives in
//   @type         the option's type, in braces: `{string[]}`
//   @default      the option's default
//   @description  Markdown, to the end of the comment

const TAGS = ["docs", "kind", "name", "file", "section", "type", "default", "description"] as const;
type Tag = (typeof TAGS)[number];

export type DocsEntry = Partial<Record<Exclude<Tag, "docs">, string>>;

/** The `@docs` comments in `source`, in order, with their tags. */
export function parseDocsComments(source: string): DocsEntry[] {
  const comments = source.match(/\/\*\*[\s\S]*?\*\//g) ?? [];
  return comments.map(commentText).filter((text) => /(^|\s)@docs\b/.test(text)).map(parseTags);
}

/** The text of a `/** … *\/` comment, without its delimiters and leading asterisks. */
function commentText(comment: string): string {
  return comment
    .slice(3, -2)
    .split("\n")
    .map((line) => line.replace(/^\s*\* ?/, ""))
    .join("\n")
    .replaceAll("*\\/", "*/")
    .trim();
}

function parseTags(text: string): DocsEntry {
  const tagPattern = new RegExp(`(?:^|\\s)@(${TAGS.join("|")})\\b`, "g");
  const entry: DocsEntry = {};
  const matches = [...text.matchAll(tagPattern)];
  matches.forEach((match, i) => {
    const tag = match[1] as Tag;
    const start = match.index + match[0].length;
    const end = matches[i + 1]?.index ?? text.length;
    const value = text.slice(start, end);
    if (tag === "docs") return;
    entry[tag] = tag === "description" ? dedent(value) : value.trim().replace(/^\{([\s\S]*)\}$/, "$1");
  });
  return entry;
}

function dedent(text: string): string {
  return text.replace(/^[ \t]*\n?/, "").trimEnd();
}

/** Inline code that survives backticks in `text`. */
function code(text: string): string {
  return text.includes("`") ? `\`\` ${text} \`\`` : `\`${text}\``;
}

/**
 * The entries as Markdown: a `##` per heading, a `###` per option, each option after a `---`. A
 * section's presets follow its options, under a `## Presets`: a `###` per preset, and a `####` per
 * option of it. Presets on their own, with no heading before them, are a `##` each, and their
 * options a `###`, for a page of their own.
 */
export function renderDocs(entries: DocsEntry[]): string {
  const out: string[] = [];
  let inPresets = false;
  let sawHeading = false;
  for (const entry of entries) {
    const heading = entry.kind === "heading";
    const preset = entry.kind === "preset";
    if (heading) {
      inPresets = false;
      sawHeading = true;
    }
    if (preset && !inPresets) {
      if (sawHeading) out.push("## Presets", "");
      inPresets = true;
    }
    const option = !heading && !preset;
    // Each option sits after a rule, in a smaller font: see .api-option in theme/custom.css.
    if (option) out.push("---", "", '<div class="api-option">', "");
    const nested = inPresets && sawHeading;
    const level = heading ? "##" : preset ? (nested ? "###" : "##") : nested ? "####" : "###";
    out.push(`${level} ${entry.name ?? "(unnamed)"}`, "");
    const meta = [
      entry.type && `**Type:** ${code(entry.type)}`,
      entry.default && `**Default:** ${code(entry.default)}`,
    ].filter(Boolean);
    if (meta.length) out.push(meta.join("<br>\n"), "");
    if (entry.description) out.push(entry.description, "");
    if (option) out.push("</div>", "");
  }
  return out.join("\n").trimEnd() + "\n";
}

/**
 * The declarations' entries, with each preset's entries, the preset and the options after it, moved
 * to the end of the section its `@section` names. Presets whose section isn't there are dropped.
 */
export function withPresets(declarations: DocsEntry[], presetFiles: DocsEntry[][]): DocsEntry[] {
  const sections: DocsEntry[][] = [];
  const byName = new Map<string, DocsEntry[]>();
  for (const entry of declarations) {
    if (entry.kind === "heading" || sections.length === 0) {
      sections.push([]);
      if (entry.name !== undefined) byName.set(entry.name, sections.at(-1)!);
    }
    sections.at(-1)!.push(entry);
  }
  for (const entries of presetFiles) {
    let into: DocsEntry[] | undefined;
    for (const entry of entries) {
      if (entry.kind === "preset") into = entry.section === undefined ? undefined : byName.get(entry.section);
      into?.push(entry);
    }
  }
  return sections.flat();
}
