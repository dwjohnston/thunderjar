#!/usr/bin/env bun
// Fails when code reaches the clock, randomness, env, files, shell, network or stdio directly.
// Such code should take an injected service instead (see src/services). oxlint can't match member
// expressions like `Date.now()`, so this runs beside it in `bun run lint`.
//
//   bun scripts/lint-ambient.ts            # check
//   bun scripts/lint-ambient.ts --update   # rewrite the exceptions file to match today's code
//
// Exempt: test code, src/services, src/log, src/cli/index.ts, src/gauntlet.
// Files that violate today are listed in scripts/lint-ambient-exceptions.json, per category.
// An entry that no longer matches is an error too, so the list only shrinks.
import { $ } from "bun";

const REPO_ROOT = Bun.fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "");
const EXCEPTIONS_PATH = `${REPO_ROOT}/scripts/lint-ambient-exceptions.json`;

export type Category = "clock" | "random" | "env" | "files" | "shell" | "network" | "stdio";

/** Bun exports whose use is ambient, by category. */
const BUN_EXPORTS: Record<string, Category> = {
  sleep: "clock",
  sleepSync: "clock",
  nanoseconds: "clock",
  randomUUIDv7: "random",
  file: "files",
  write: "files",
  Glob: "files",
  $: "shell",
  spawn: "shell",
  spawnSync: "shell",
  serve: "network",
  connect: "network",
  listen: "network",
  fetch: "network",
  stdin: "stdio",
  stdout: "stdio",
  stderr: "stdio",
  env: "env",
};

const PATTERNS: [Category, RegExp][] = [
  ["clock", /\bDate\.now\s*\(|\bnew Date\s*\(\s*\)|\bperformance\.now\s*\(|\b(?:setTimeout|setInterval)\s*\(/],
  ["random", /\bMath\.random\s*\(|\bcrypto\.(?:randomUUID|getRandomValues)\s*\(|\brandomUUID\s*\(/],
  ["env", /\bprocess\.(?:env|cwd)\b|\bimport\.meta\.env\b/],
  ["network", /(?<![.\w])fetch\s*\(|\bnew (?:WebSocket|EventSource)\s*\(/],
  ["stdio", /\bprocess\.(?:stdin|stdout|stderr)\b|\bconsole\.\w+/],
];

const EXEMPT = [
  /\.(?:test|humans|comprehensive|stories)\./,
  /^src\/services\//,
  /^src\/log\//,
  /^src\/cli\/index\.ts$/,
  /^src\/gauntlet\//,
];

/** Replaces comments and string contents with spaces, so mentions in prose don't count. */
function blankCommentsAndStrings(source: string): string {
  return source.replace(
    /\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g,
    (m) => (m[0] === "/" ? m.replace(/[^\n]/g, " ") : m[0] + " ".repeat(m.length - 2) + m[0]),
  );
}

/** The ambient categories a source file touches. */
export function ambientCategories(source: string): Category[] {
  const found = new Set<Category>();
  // Imports must be read before strings are blanked, since "bun" is a string.
  const noComments = source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "");
  for (const m of noComments.matchAll(/import\s*(?:type\s+)?\{([^}]*)\}\s*from\s*["']bun["']/g)) {
    if (/^\s*import\s+type/.test(m[0])) continue;
    for (const part of m[1]!.split(",")) {
      const name = part.trim().replace(/^type\s.*/, "").split(/\s+as\s+/)[0]!.trim();
      const category = BUN_EXPORTS[name];
      if (category) found.add(category);
    }
  }
  const code = blankCommentsAndStrings(source);
  for (const m of code.matchAll(/\bBun\.(\w+|\$)/g)) {
    const category = BUN_EXPORTS[m[1]!];
    if (category) found.add(category);
  }
  for (const [category, pattern] of PATTERNS) if (pattern.test(code)) found.add(category);
  return [...found].sort();
}

export function isExempt(path: string): boolean {
  return EXEMPT.some((re) => re.test(path));
}

export type Exceptions = Record<string, Category[]>;

/** Violations not covered by the exceptions, and exceptions that no longer match. */
export function compare(actual: Exceptions, allowed: Exceptions): string[] {
  const problems: string[] = [];
  for (const [path, cats] of Object.entries(actual)) {
    const extra = cats.filter((c) => !(allowed[path] ?? []).includes(c));
    if (extra.length > 0) problems.push(`${path}: reaches ${extra.join(", ")} directly. Take an injected service instead.`);
  }
  for (const [path, cats] of Object.entries(allowed)) {
    const stale = cats.filter((c) => !(actual[path] ?? []).includes(c));
    if (stale.length > 0) problems.push(`${path}: no longer uses ${stale.join(", ")}. Remove it from lint-ambient-exceptions.json.`);
  }
  return problems;
}

if (import.meta.main) {
  const out = await $`git ls-files --cached --others --exclude-standard src`.cwd(REPO_ROOT).text();
  const paths = out.split("\n").filter((p) => /\.(?:ts|tsx)$/.test(p) && !isExempt(p));
  const actual: Exceptions = {};
  for (const path of paths) {
    const file = Bun.file(`${REPO_ROOT}/${path}`);
    if (!(await file.exists())) continue;
    const cats = ambientCategories(await file.text());
    if (cats.length > 0) actual[path] = cats;
  }
  if (process.argv.includes("--update")) {
    const sorted = Object.fromEntries(Object.entries(actual).sort(([a], [b]) => a.localeCompare(b)));
    await Bun.write(EXCEPTIONS_PATH, JSON.stringify(sorted, null, 2) + "\n");
    process.exit(0);
  }
  const allowed: Exceptions = await Bun.file(EXCEPTIONS_PATH).json();
  const problems = compare(actual, allowed);
  if (problems.length > 0) {
    console.error("Ambient non-determinism found:");
    for (const p of problems) console.error(`  ${p}`);
    process.exit(1);
  }
}
