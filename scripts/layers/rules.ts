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

// What each layer of src/ may import. See README.md beside this file.

/** A layer of src/: a top-level folder, or `main` for src/main.ts. One feature is `features/<name>`. */
export type Layer = string;

type Allowed = {
  /** Layers it may import anything from. */
  any: string[];
  /** Layers it may import only types from, and classes named `*Error`. */
  typesOnly?: string[];
};

/** `features` in a list means the layer's own feature only, unless the layer is `cli` or `main`. */
export const MAY_IMPORT: Record<string, Allowed> = {
  // domain: only to validate arguments and name a ConfigError; a command never does the work itself.
  cli: { any: ["cli", "features", "domain", "utils", "log"], typesOnly: ["services"] },
  // The viewer's browser app: it's given its data, so it reads the shapes and the pure logic.
  viewApp: { any: ["viewApp", "domain", "utils"], typesOnly: ["services"] },
  features: { any: ["features", "domain", "instruments", "utils", "log"], typesOnly: ["services"] },
  domain: { any: ["domain", "utils", "log"], typesOnly: ["services"] },
  services: { any: ["services", "utils", "log"] },
  export: { any: ["export", "domain", "utils"] },
  instruments: { any: ["instruments", "domain", "utils"] },
  // A published entry point for users' measurement tests: its index.ts builds the real services it needs.
  measureTesting: { any: ["measureTesting", "export", "instruments", "domain", "utils", "services"] },
  utils: { any: ["utils"] },
  log: { any: ["log"] },
};

const VIEW_APP = "src/cli/commands/view/app/";

/** The layer of `path`, relative to the repo root, or undefined if the check doesn't apply to it. */
export function layerOf(path: string): Layer | undefined {
  if (!/^src\/.*\.tsx?$/.test(path) || path.startsWith("src/gauntlet/")) return undefined;
  // The composition roots: the CLI's, and the viewer's app's in the browser.
  if (path === "src/main.ts" || path === `${VIEW_APP}main.tsx`) return "main";
  if (path.startsWith(VIEW_APP)) return "viewApp";
  const [, top, second] = path.split("/");
  if (top === "features") return `features/${second}`;
  return top;
}

/** Test code: it may import anything, and only it may import src/testing. */
export function isTestCode(path: string): boolean {
  return (
    /\.(test|stories)\.tsx?$/.test(path) ||
    path.endsWith("TestSupport.ts") ||
    path.startsWith("src/testing/") ||
    /\/testing\//.test(path) ||
    /(^|\/)Fake[A-Z]\w*\.ts$/.test(path)
  );
}

export type Import = { line: number; specifier: string; /** Resolved, relative to the repo root. */ target: string; typeOnly: boolean; names: string[] };

const normalise = (path: string) => {
  const out: string[] = [];
  for (const part of path.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  return out.join("/");
};

/** The relative imports and re-exports of `source`, the file at `path`. */
export function importsOf(path: string, source: string): Import[] {
  const found: Import[] = [];
  const dir = path.slice(0, path.lastIndexOf("/"));
  const statement = /(?:^|\n)\s*(import|export)\s+(type\s+)?([^"';]*?)\s*from\s*["'](\.{1,2}\/[^"']+)["']|import\(\s*["'](\.{1,2}\/[^"']+)["']\s*\)/g;
  for (const match of source.matchAll(statement)) {
    const specifier = match[4] ?? match[5]!;
    const line = source.slice(0, match.index + match[0].indexOf(specifier)).split("\n").length;
    const clause = match[3] ?? "";
    const names = clause
      .replace(/[{}*]/g, " ")
      .split(",")
      .map((name) => name.trim())
      .filter(Boolean);
    const braced = clause.includes("{");
    const typeOnly = match[2] !== undefined || (braced && names.length > 0 && names.every((name) => name.startsWith("type ")));
    found.push({ line, specifier, target: normalise(`${dir}/${specifier}`), typeOnly, names: names.map((name) => name.replace(/^type\s+/, "").split(/\s+as\s+/)[0]!) });
  }
  return found;
}

export type Violation = { path: string; line: number; message: string };

/** The imports of `source`, the file at `path`, that its layer may not make. */
export function violations(path: string, source: string): Violation[] {
  const from = layerOf(path);
  if (from === undefined || from === "main" || from === "testing") return [];
  const test = isTestCode(path);
  const found: Violation[] = [];
  for (const { line, specifier, target, typeOnly, names } of importsOf(path, source)) {
    // A page, a stylesheet or data isn't code of a layer, e.g. the viewer's index.html, which `view`'s command hands to its feature.
    if (/\.(html|css|json|svg|png)$/.test(target)) continue;
    const to = layerOf(target.endsWith(".ts") || target.endsWith(".tsx") ? target : `${target}.ts`);
    if (to === undefined) continue;
    const say = (message: string) => found.push({ path, line, message: `${message}: ${specifier}` });
    if (test) continue;
    if (to === "testing" || isTestCode(target)) {
      say("test support, or a fake, imported by non-test code");
      continue;
    }
    if (to === "main") {
      say("src/main.ts is the entry point: nothing imports it");
      continue;
    }
    const allowed = MAY_IMPORT[from.split("/")[0]!];
    if (allowed === undefined) {
      say(`src/${from}/ isn't a layer`);
      continue;
    }
    const toTop = to.split("/")[0]!;
    if (from.startsWith("features/") && toTop === "features" && to !== from) {
      say(`${from} imports another feature`);
      continue;
    }
    if (allowed.any.includes(toTop)) continue;
    if (allowed.typesOnly?.includes(toTop)) {
      if (typeOnly || (names.length > 0 && names.every((name) => name.endsWith("Error")))) continue;
      say(`${from} may import only types from ${toTop}: take the service as a dependency`);
      continue;
    }
    say(`${from} may not import ${toTop}`);
  }
  return found;
}
