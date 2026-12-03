import { describe, expect, test } from "bun:test";
import { parseDocsComments, renderDocs, withHelpers } from "./docgen.ts";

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

describe("helpers", () => {
  const declarations = [
    { kind: "heading", name: "declareCodeState" },
    { name: "files" },
    { kind: "heading", name: "declareConfig" },
  ];

  test("withHelpers moves a helper and its options to the end of its section", () => {
    const helper = [{ kind: "helper", name: "codeStateGitCheckout", section: "declareCodeState" }, { name: "repo" }];
    expect(withHelpers(declarations, [helper]).map((entry) => entry.name)).toEqual([
      "declareCodeState",
      "files",
      "codeStateGitCheckout",
      "repo",
      "declareConfig",
    ]);
  });

  test("withHelpers drops a helper whose section isn't there", () => {
    const helper = [{ kind: "helper", name: "lost", section: "declareNothing" }, { name: "repo" }];
    expect(withHelpers(declarations, [helper])).toEqual(declarations);
  });

  test("renderDocs lists helpers under a Helpers heading, with their options a level down", () => {
    const markdown = renderDocs([
      { kind: "heading", name: "declareCodeState" },
      { kind: "helper", name: "codeStateGitCheckout", description: "Checks out." },
      { name: "repo", type: "string" },
    ]);
    expect(markdown).toContain("## Helpers\n\n### codeStateGitCheckout\n\nChecks out.\n");
    expect(markdown).toContain('<div class="api-option">\n\n#### repo\n');
  });

  test("renderDocs puts helpers with no heading before them a level up, for a page of their own", () => {
    const markdown = renderDocs([{ kind: "helper", name: "codeStateGitCheckout" }, { name: "repo" }]);
    expect(markdown).not.toContain("## Helpers");
    expect(markdown).toStartWith("## codeStateGitCheckout\n");
    expect(markdown).toContain('<div class="api-option">\n\n### repo\n');
  });
});
