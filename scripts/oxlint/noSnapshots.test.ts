/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Model: claude-opus-5-5
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

// Runs the real oxlint, with the repo's config, over files in a temp folder.
import { $ } from "bun";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

const REPO_ROOT = Bun.fileURLToPath(new URL("../..", import.meta.url));
const DIR = `${REPO_ROOT}/.tmp-no-snapshots`;

/** The messages oxlint reports for `code` saved as `name`. */
async function lint(name: string, code: string): Promise<string[]> {
  await Bun.write(`${DIR}/${name}`, code);
  const out = await $`./node_modules/.bin/oxlint -f json ${DIR}/${name}`.cwd(REPO_ROOT).nothrow().text();
  const { diagnostics } = JSON.parse(out) as { diagnostics: { message: string }[] };
  return diagnostics.map((d) => d.message).filter((m) => m.includes("snapshots are only allowed"));
}

const SNAPSHOT = 'import { expect, test } from "bun:test";\ntest("adds", () => { expect(1 + 1).toMatchSnapshot(); });\n';

describe("thunderjar/no-snapshots", () => {
  beforeAll(async () => {
    await $`mkdir -p ${DIR}`;
  });
  afterAll(async () => {
    await $`rm -rf ${DIR}`;
  });

  test("flags a snapshot in a test", async () => {
    expect(await lint("sum.test.ts", SNAPSHOT)).toEqual(["toMatchSnapshot: snapshots are only allowed in *.humans.* files."]);
  });

  test("flags an inline snapshot", async () => {
    expect(await lint("inline.test.ts", SNAPSHOT.replace("toMatchSnapshot()", "toMatchInlineSnapshot()"))).toHaveLength(1);
  });

  test("allows a snapshot in a *.humans.* file", async () => {
    expect(await lint("sum.humans.test.ts", SNAPSHOT)).toEqual([]);
  });

  test("ignores the name in a comment or a string", async () => {
    expect(await lint("notes.test.ts", '// toMatchSnapshot\nexport const hint = "toMatchSnapshot";\n')).toEqual([]);
  });
});
