#!/usr/bin/env bun
// Fails when code in src/ reaches ambient non-determinism directly: the clock, randomness, env, files, shell,
// network or stdio. It should take the injected service instead (see src/services/AGENTS.md).
//
//   bun scripts/lint-ambient.ts
//
// Exempt: src/services, src/log, src/cli/index.ts (the composition root), src/testing and *.test.* files.
// Files that break the rule today are listed in scripts/lint-ambient.exceptions.json, per file and category,
// so a new violation in a listed file still fails. An exception with no violation left also fails, so the list shrinks.
import { $ } from "bun";
import { parseSync } from "oxc-parser";

const REPO_ROOT = Bun.fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "");
const EXCEPTIONS_PATH = `${REPO_ROOT}/scripts/lint-ambient.exceptions.json`;

export type Category = "clock" | "random" | "env" | "fs" | "shell" | "network" | "stdio";

export type Use = { path: string; line: number; category: Category; use: string };

/** Member paths, e.g. `Date.now` or `process.env`, and the category each one reaches. */
const MEMBERS: Record<string, Category> = {
  "Date.now": "clock",
  "performance.now": "clock",
  "process.hrtime": "clock",
  "Bun.sleep": "clock",
  "Bun.sleepSync": "clock",
  "Bun.nanoseconds": "clock",
  "Math.random": "random",
  "crypto.randomUUID": "random",
  "crypto.getRandomValues": "random",
  "Bun.randomUUIDv7": "random",
  "process.env": "env",
  "process.argv": "env",
  "process.cwd": "env",
  "process.platform": "env",
  "process.pid": "env",
  "Bun.env": "env",
  "Bun.file": "fs",
  "Bun.write": "fs",
  "Bun.Glob": "fs",
  "Bun.$": "shell",
  "Bun.spawn": "shell",
  "Bun.spawnSync": "shell",
  "Bun.serve": "network",
  "Bun.connect": "network",
  "Bun.listen": "network",
  "Bun.udpSocket": "network",
  "process.stdin": "stdio",
  "process.stdout": "stdio",
  "process.stderr": "stdio",
  "Bun.stdin": "stdio",
  "Bun.stdout": "stdio",
  "Bun.stderr": "stdio",
  console: "stdio",
};

/** Global functions, called or constructed by name, and the category each one reaches. */
const GLOBAL_CALLS: Record<string, Category> = {
  fetch: "network",
  WebSocket: "network",
  setTimeout: "clock",
  setInterval: "clock",
  setImmediate: "clock",
};

/** Named imports from `bun` that reach a category. */
const BUN_IMPORTS: Record<string, Category> = {
  $: "shell",
  spawn: "shell",
  spawnSync: "shell",
  file: "fs",
  write: "fs",
  Glob: "fs",
  env: "env",
  sleep: "clock",
  sleepSync: "clock",
  nanoseconds: "clock",
  randomUUIDv7: "random",
  serve: "network",
  connect: "network",
  listen: "network",
  udpSocket: "network",
  stdin: "stdio",
  stdout: "stdio",
  stderr: "stdio",
};

/** Node built-in modules, by bare name, that reach a category (the `node:` prefix is banned by oxlint). */
const MODULES: Record<string, Category> = {
  fs: "fs",
  "fs/promises": "fs",
  child_process: "shell",
  crypto: "random",
  os: "env",
  process: "env",
  net: "network",
  http: "network",
  https: "network",
  tls: "network",
  dgram: "network",
  dns: "network",
  readline: "stdio",
  "readline/promises": "stdio",
  timers: "clock",
  "timers/promises": "clock",
  perf_hooks: "clock",
};

/** Paths outside the rule, as a regex on the repo-relative path. src/gauntlet is not Thunderjar code, see AGENTS.md. */
const EXEMPT = [/^src\/gauntlet\//, /^src\/services\//, /^src\/log\//, /^src\/testing\//, /^src\/cli\/index\.ts$/, /\.test\.[jt]sx?$/];

export function isChecked(path: string): boolean {
  return path.startsWith("src/") && /\.[jt]sx?$/.test(path) && !EXEMPT.some((re) => re.test(path));
}

/** The dotted name of `a.b.c`, or undefined for anything that isn't a plain member chain. */
function dotted(node: any): string | undefined {
  if (node.type === "Identifier") return node.name;
  if (node.type !== "MemberExpression") return undefined;
  const object = dotted(node.object);
  if (object === undefined) return undefined;
  if (!node.computed && node.property.type === "Identifier") return `${object}.${node.property.name}`;
  if (node.computed && node.property.type === "Literal" && typeof node.property.value === "string") {
    return `${object}.${node.property.value}`;
  }
  return undefined;
}

/** Every node in `root`, depth first. */
function* nodesOf(root: unknown): Generator<any> {
  if (Array.isArray(root)) {
    for (const child of root) yield* nodesOf(child);
    return;
  }
  if (!root || typeof root !== "object") return;
  const node = root as Record<string, unknown>;
  if (typeof node.type === "string") yield node;
  for (const [key, value] of Object.entries(node)) {
    if (key !== "parent" && value && typeof value === "object") yield* nodesOf(value);
  }
}

/** The ambient uses in `source`, with the 1-based line of each. Spans are byte offsets, so lines count bytes. */
export function ambientUses(path: string, source: string): Use[] {
  if (!isChecked(path)) return [];
  const bytes = new TextEncoder().encode(source);
  const lineAt = (offset: number) => {
    let line = 1;
    for (let i = 0; i < offset && i < bytes.length; i++) if (bytes[i] === 10) line++;
    return line;
  };
  const { program } = parseSync(path, source);
  const uses: Use[] = [];
  const add = (node: any, category: Category, use: string) => uses.push({ path, line: lineAt(node.start), category, use });

  for (const node of nodesOf(program)) {
    if (node.type === "ImportDeclaration" && node.importKind !== "type") {
      const source = node.source.value as string;
      if (source === "bun") {
        for (const spec of node.specifiers) {
          const name = spec.imported?.name ?? spec.imported?.value;
          if (spec.importKind === "type" || !name) continue;
          const category = BUN_IMPORTS[name];
          if (category) add(spec, category, `import { ${name} } from "bun"`);
        }
      } else if (MODULES[source]) {
        add(node, MODULES[source], `import from "${source}"`);
      }
    } else if (node.type === "ImportExpression" && node.source.type === "Literal") {
      const category = MODULES[node.source.value];
      if (category) add(node, category, `import("${node.source.value}")`);
    } else if (node.type === "MemberExpression") {
      const name = dotted(node);
      if (name !== undefined && MEMBERS[name]) add(node, MEMBERS[name], name);
    } else if ((node.type === "CallExpression" || node.type === "NewExpression") && node.callee.type === "Identifier") {
      const name = node.callee.name as string;
      if (GLOBAL_CALLS[name]) add(node, GLOBAL_CALLS[name], `${name}()`);
      else if (name === "Date" && node.arguments.length === 0) add(node, "clock", "Date() with no time");
    }
  }
  return uses;
}

/** The ambient uses that no exception lists, by file and category. */
export function unlisted(uses: Use[], exceptions: Record<string, Category[]>): Use[] {
  return uses.filter((u) => !exceptions[u.path]?.includes(u.category));
}

/** The exceptions that no longer match any use. */
export function staleExceptions(uses: Use[], exceptions: Record<string, Category[]>): { path: string; category: Category }[] {
  return Object.entries(exceptions).flatMap(([path, categories]) =>
    categories.filter((category) => !uses.some((u) => u.path === path && u.category === category)).map((category) => ({ path, category })),
  );
}

if (import.meta.main) {
  const out = await $`git ls-files --cached --others --exclude-standard -- src`.cwd(REPO_ROOT).text();
  const paths = out.split("\n").filter(isChecked);
  const uses = (await Promise.all(paths.map(async (p) => ambientUses(p, await Bun.file(`${REPO_ROOT}/${p}`).text())))).flat();
  const exceptions: Record<string, Category[]> = await Bun.file(EXCEPTIONS_PATH).json();
  const bad = unlisted(uses, exceptions);
  const stale = staleExceptions(uses, exceptions);

  if (bad.length > 0) {
    console.error("Ambient non-determinism outside src/services, src/log and src/cli/index.ts. Take an injected service instead (see src/services/AGENTS.md):");
    for (const { path, line, category, use } of bad) console.error(`  ${path}:${line}  ${category}: ${use}`);
    console.error("Or, for code that predates this rule, list the file and category in scripts/lint-ambient.exceptions.json.");
  }
  if (stale.length > 0) {
    console.error("Exceptions with no violation left. Remove them from scripts/lint-ambient.exceptions.json:");
    for (const { path, category } of stale) console.error(`  ${path}  ${category}`);
  }
  if (bad.length > 0 || stale.length > 0) process.exit(1);
}
