import { describe, expect, test } from "bun:test";
import { parseDocsComments, renderDocs, withPresets } from "./docgen.ts";

describe("parseDocsComments", () => {
  test("reads only comments tagged @docs", () => {
    const source = `
/** Not documented. */
/**
 * @docs
 * @kind heading
 * @name declareConfig
 * @file thunderjar.config.ts
 * @description
 * Where things are kept.
 */
type A = {
  /** @docs @name imageStore @type {{ repository: string } | null} @description The registry. */
  imageStore: unknown;
};`;
    expect(parseDocsComments(source)).toEqual([
      { kind: "heading", name: "declareConfig", file: "thunderjar.config.ts", description: "Where things are kept." },
      { name: "imageStore", type: "{ repository: string } | null", description: "The registry." },
    ]);
  });

  test("keeps a description's code blocks and indentation", () => {
    const source = `/**
 * @docs
 * @name cli
 * @description
 * Runs it.
 *
 * \`\`\`ts
 * cli: (ctx) => "go",
 *   // indented
 * \`\`\`
 */`;
    expect(parseDocsComments(source)[0]?.description).toBe(
      'Runs it.\n\n```ts\ncli: (ctx) => "go",\n  // indented\n```',
    );
  });

  test("unescapes */ written as *\\/", () => {
    const source = "/** @docs @name glob @description `**\\\\/isPrime.ts` */".replace("\\\\", "\\");
    expect(parseDocsComments(source)[0]?.description).toBe("`**/isPrime.ts`");
  });
});

describe("renderDocs", () => {
  test("renders headings, options, and their type and default, but not the file", () => {
    expect(
      renderDocs([
        { kind: "heading", name: "declareConfig", file: "thunderjar.config.ts", description: "Where." },
        { name: "build", type: "{ ssh?: boolean }", default: "{}", description: "Secrets." },
      ]),
    ).toBe(
      "## declareConfig\n\nWhere.\n\n" +
        '---\n\n<div class="api-option">\n\n### build\n\n**Type:** `{ ssh?: boolean }`<br>\n**Default:** `{}`\n\nSecrets.\n\n</div>\n',
    );
  });

  test("wraps a type holding backticks in double backticks", () => {
    expect(renderDocs([{ name: "harnessModel", type: "`${h}/${m}`[]" }])).toContain("**Type:** `` `${h}/${m}`[] ``");
  });
});

describe("presets", () => {
  const declarations = [
    { kind: "heading", name: "declareCodeState" },
    { name: "files" },
    { kind: "heading", name: "declareConfig" },
  ];

  test("withPresets moves a preset and its options to the end of its section", () => {
    const preset = [{ kind: "preset", name: "codeStateGitCheckout", section: "declareCodeState" }, { name: "repo" }];
    expect(withPresets(declarations, [preset]).map((entry) => entry.name)).toEqual([
      "declareCodeState",
      "files",
      "codeStateGitCheckout",
      "repo",
      "declareConfig",
    ]);
  });

  test("withPresets drops a preset whose section isn't there", () => {
    const preset = [{ kind: "preset", name: "lost", section: "declareNothing" }, { name: "repo" }];
    expect(withPresets(declarations, [preset])).toEqual(declarations);
  });

  test("renderDocs lists presets under a Presets heading, with their options a level down", () => {
    const markdown = renderDocs([
      { kind: "heading", name: "declareCodeState" },
      { kind: "preset", name: "codeStateGitCheckout", description: "Checks out." },
      { name: "repo", type: "string" },
    ]);
    expect(markdown).toContain("## Presets\n\n### codeStateGitCheckout\n\nChecks out.\n");
    expect(markdown).toContain('<div class="api-option">\n\n#### repo\n');
  });

  test("renderDocs puts presets with no heading before them a level up, for a page of their own", () => {
    const markdown = renderDocs([{ kind: "preset", name: "codeStateGitCheckout" }, { name: "repo" }]);
    expect(markdown).not.toContain("## Presets");
    expect(markdown).toStartWith("## codeStateGitCheckout\n");
    expect(markdown).toContain('<div class="api-option">\n\n### repo\n');
  });
});
