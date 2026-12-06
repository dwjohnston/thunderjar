/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Session Id: session_01LCLeLhW7p3Zf3iMZbeL7t9
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

// The published entry points, `thunderjar` and `thunderjar/testing`, are shipped as source: every
// file they import, directly or not, must be in package.json's `files`, and none may be the CLI's.
import { describe, expect, test } from "bun:test";
import { importsOf } from "./layers/rules.ts";

const REPO_ROOT = Bun.fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "");

const packageJson = (await Bun.file(`${REPO_ROOT}/package.json`).json()) as { files: string[]; exports: Record<string, string> };

/** Every file under src/ that the file at `entry` imports, directly or not, itself included. Type-only imports count: the package ships its types as source. */
async function importedFrom(entry: string): Promise<string[]> {
  const seen = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const next = queue.pop()!;
    const path = /\.tsx?$/.test(next) ? next : `${next}.ts`;
    if (seen.has(path)) continue;
    seen.add(path);
    const source = await Bun.file(`${REPO_ROOT}/${path}`).text();
    queue.push(...importsOf(path, source).map(({ target }) => target));
  }
  return [...seen].sort();
}

const shipped = packageJson.files.filter((pattern) => !pattern.startsWith("!"));
const excluded = packageJson.files.filter((pattern) => pattern.startsWith("!")).map((pattern) => new Bun.Glob(pattern.slice(1)));
const isShipped = (path: string) => shipped.some((folder) => path === folder || path.startsWith(`${folder}/`)) && !excluded.some((glob) => glob.match(path));

describe("the published entry points", () => {
  for (const [name, entry] of Object.entries(packageJson.exports)) {
    test(`${name}: every file it imports is in package.json's files`, async () => {
      const imported = await importedFrom(entry.replace(/^\.\//, ""));
      expect(imported.filter((path) => !isShipped(path))).toEqual([]);
    });

    test(`${name}: imports nothing of the CLI, the features or the entry point`, async () => {
      const imported = await importedFrom(entry.replace(/^\.\//, ""));
      expect(imported.filter((path) => /^src\/(cli|features|main\.ts|testing)/.test(path))).toEqual([]);
    });
  }
});
