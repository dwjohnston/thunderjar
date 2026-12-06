#!/usr/bin/env bun
// Fails when code in src/ reaches ambient non-determinism directly: the clock, randomness, env,
// files, shell, network or stdio. It should take an injected service from src/services instead.
// See "Dependency injection" in HUMANS.md.
//
//   bun scripts/lint-ambient.ts
//
// Exempt: src/services, src/log, src/cli/index.ts (the composition root), src/gauntlet, and test
// code: *.test.*, *.stories.*, *TestSupport.*, src/testing, and src/measureTesting (the
// `thunderjar/testing` export, which runs in measurement tests).
//
// Files that violated when this lint was added are listed, with what they reach, in
// lint-ambient.exceptions.json. A new use fails; so does an entry that's no longer needed, so the
// list only shrinks.
import { $ } from "bun";
import { parseSync } from "oxc-parser";

const REPO_ROOT = Bun.fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "");
const EXCEPTIONS_PATH = `${REPO_ROOT}/scripts/lint-ambient.exceptions.json`;

export type Kind = "clock" | "random" | "env" | "files" | "shell" | "network" | "stdio";
export type Use = { path: string; line: number; what: string; kind: Kind };

/** Members of a global object that are ambient, e.g. `process.env`. `Bun.*` also covers `import { … } from "bun"`. */
const MEMBERS: Record<string, Record<string, Kind>> = {
  Bun: {
    env: "env", argv: "env", cwd: "env", main: "env",
    nanoseconds: "clock", sleep: "clock", sleepSync: "clock",
    randomUUIDv7: "random",
    file: "files", write: "files", Glob: "files", mmap: "files",
    $: "shell", spawn: "shell", spawnSync: "shell", which: "shell",
    serve: "network", connect: "network", listen: "network", udpSocket: "network", fetch: "network",
    SQL: "network", sql: "network", s3: "network", S3Client: "network", redis: "network", RedisClient: "network",
    stdin: "stdio", stdout: "stdio", stderr: "stdio",
  },
  process: {
    env: "env", argv: "env", cwd: "env", chdir: "env",
    hrtime: "clock", uptime: "clock",
    stdin: "stdio", stdout: "stdio", stderr: "stdio",
  },
  Date: { now: "clock" },
  performance: { now: "clock" },
  Math: { random: "random" },
  crypto: { randomUUID: "random", getRandomValues: "random" },
  AbortSignal: { timeout: "clock" },
};

/** Globals that are ambient wherever they're referenced, e.g. `fetch` or `setTimeout`. */
const GLOBALS: Record<string, Kind> = {
  fetch: "network", WebSocket: "network", EventSource: "network", XMLHttpRequest: "network",
  setTimeout: "clock", setInterval: "clock",
};

/** Modules that are ambient to import at all. */
const MODULES: Record<string, Kind> = { "bun:sqlite": "files" };

/** Type-only subtrees, which can't reach anything at runtime. */
const SKIP = new Set(["TSTypeAnnotation", "TSTypeAliasDeclaration", "TSInterfaceDeclaration", "TSTypeParameterInstantiation", "TSTypeParameterDeclaration", "TSTypeQuery", "TSDeclareFunction", "TSModuleDeclaration"]);

// oxc's AST is ESTree-shaped; this is all of it the lint reads.
type Node = { type: string; start: number; [key: string]: unknown };
const isNode = (value: unknown): value is Node => typeof value === "object" && value !== null && typeof (value as Node).type === "string";

function children(node: Node): Node[] {
  return Object.entries(node).flatMap(([key, value]) => (key === "parent" ? [] : Array.isArray(value) ? value.filter(isNode) : isNode(value) ? [value] : []));
}

function walk(node: Node, visit: (node: Node, parent: Node | undefined) => void, parent?: Node): void {
  if (SKIP.has(node.type)) return;
  visit(node, parent);
  for (const child of children(node)) walk(child, visit, node);
}

/** Every name the file binds itself, from declarations, parameters and imports. A global by one of these names is taken to be shadowed. */
function boundNames(program: Node): Set<string> {
  const names = new Set<string>();
  const bind = (pattern: unknown): void => {
    if (!isNode(pattern)) return;
    if (pattern.type === "Identifier") names.add(pattern.name as string);
    else if (pattern.type === "ObjectPattern") for (const p of pattern.properties as Node[]) bind(p.type === "RestElement" ? p.argument : p.value);
    else if (pattern.type === "ArrayPattern") for (const p of pattern.elements as unknown[]) bind(p);
    else if (pattern.type === "RestElement") bind(pattern.argument);
    else if (pattern.type === "AssignmentPattern") bind(pattern.left);
    else if (pattern.type === "TSParameterProperty") bind(pattern.parameter);
  };
  walk(program, (node) => {
    if (node.type === "VariableDeclarator") bind(node.id);
    else if (node.type === "FunctionDeclaration" || node.type === "FunctionExpression" || node.type === "ArrowFunctionExpression") {
      bind(node.id);
      for (const param of node.params as Node[]) bind(param);
    } else if (node.type === "ClassDeclaration") bind(node.id);
    else if (node.type === "CatchClause") bind(node.param);
    else if (node.type === "ImportDeclaration") for (const s of node.specifiers as Node[]) bind(s.local);
  });
  return names;
}

/** The property name of a member expression, if it's static: `a.b` or `a["b"]`. */
function propertyName(member: Node): string | undefined {
  const property = member.property as Node;
  if (!member.computed && property.type === "Identifier") return property.name as string;
  if (member.computed && property.type === "Literal" && typeof property.value === "string") return property.value;
  return undefined;
}

/** Is this identifier a reference to a variable, rather than a property name, key or label? */
function isReference(node: Node, parent: Node | undefined): boolean {
  if (!parent) return true;
  if (parent.type === "MemberExpression" && parent.property === node && !parent.computed) return false;
  if ((parent.type === "Property" || parent.type === "MethodDefinition" || parent.type === "PropertyDefinition") && parent.key === node && !parent.computed) {
    return parent.type === "Property" && parent.shorthand === true && parent.value === node;
  }
  return !["LabeledStatement", "BreakStatement", "ContinueStatement", "ImportSpecifier", "ExportSpecifier", "ImportDefaultSpecifier", "ImportNamespaceSpecifier"].includes(parent.type);
}

/** Each direct use of the clock, randomness, env, files, shell, network or stdio in `source`. */
export function ambientUses(path: string, source: string): Use[] {
  const { program, errors } = parseSync(path, source);
  const error = errors.find((e) => e.severity === "Error");
  if (error) throw new Error(`${path} doesn't parse: ${error.message}`);
  const root = program as unknown as Node;
  const bound = boundNames(root);
  // `import * as bun from "bun"` or `import bun from "bun"`: `bun.file` is `Bun.file`.
  const bunAliases = new Set<string>();
  const uses: Use[] = [];
  const lineOf = (offset: number) => source.slice(0, offset).split("\n").length;
  const add = (node: Node, what: string, kind: Kind) => uses.push({ path, line: lineOf(node.start), what, kind });

  walk(root, (node, parent) => {
    if (node.type === "ImportDeclaration" && node.importKind !== "type") {
      const module = (node.source as Node).value as string;
      if (MODULES[module]) add(node, `import "${module}"`, MODULES[module]);
      if (module !== "bun") return;
      for (const specifier of node.specifiers as Node[]) {
        if (specifier.type !== "ImportSpecifier") bunAliases.add((specifier.local as Node).name as string);
        else if (specifier.importKind !== "type") {
          const imported = specifier.imported as Node;
          const name = (imported.name ?? imported.value) as string;
          if (MEMBERS.Bun![name]) add(specifier, `Bun.${name}`, MEMBERS.Bun![name]);
        }
      }
    } else if (node.type === "MemberExpression") {
      const object = node.object as Node;
      const name = propertyName(node);
      if (name === undefined) return;
      if (object.type === "MetaProperty" && name === "env") return add(node, "import.meta.env", "env");
      if (object.type !== "Identifier") return;
      const global = bunAliases.has(object.name as string) ? "Bun" : (object.name as string);
      if (global !== "Bun" && bound.has(global)) return;
      const kind = MEMBERS[global]?.[name];
      if (kind) add(node, `${global}.${name}`, kind);
    } else if (node.type === "NewExpression" || node.type === "CallExpression") {
      const callee = node.callee as Node;
      // `new Date(x)` is deterministic; `new Date()` and `Date()` read the clock.
      const now = node.type === "CallExpression" || (node.arguments as unknown[]).length === 0;
      if (callee.type === "Identifier" && callee.name === "Date" && now && !bound.has("Date")) add(node, node.type === "NewExpression" ? "new Date()" : "Date()", "clock");
    } else if (node.type === "Identifier") {
      const name = node.name as string;
      const kind = GLOBALS[name];
      if (kind && !bound.has(name) && isReference(node, parent)) add(node, name, kind);
    }
  });
  return uses;
}

/** Is `path` checked at all? */
export function isLinted(path: string): boolean {
  if (!path.startsWith("src/") || !/\.(ts|tsx|mts|cts)$/.test(path)) return false;
  if (["src/services/", "src/log/", "src/gauntlet/", "src/testing/", "src/measureTesting/"].some((dir) => path.startsWith(dir))) return false;
  if (path === "src/cli/index.ts") return false;
  const name = path.slice(path.lastIndexOf("/") + 1);
  return !/\.(test|stories)\.|TestSupport\./.test(name);
}

export type Exceptions = Record<string, string[]>;

/** The uses `exceptions` doesn't allow, and the exceptions no use needs any more. */
export function check(uses: Use[], exceptions: Exceptions): { violations: Use[]; stale: { path: string; what: string }[] } {
  const violations = uses.filter((use) => !exceptions[use.path]?.includes(use.what));
  const used = new Set(uses.map((use) => `${use.path}\0${use.what}`));
  const stale = Object.entries(exceptions).flatMap(([path, whats]) => whats.filter((what) => !used.has(`${path}\0${what}`)).map((what) => ({ path, what })));
  return { violations, stale };
}

if (import.meta.main) {
  const out = await $`git ls-files --cached --others --exclude-standard -- src`.cwd(REPO_ROOT).text();
  const paths = out.split("\n").filter(isLinted);
  const uses = (await Promise.all(paths.map(async (p) => ambientUses(p, await Bun.file(`${REPO_ROOT}/${p}`).text())))).flat();
  const exceptions: Exceptions = await Bun.file(EXCEPTIONS_PATH).json();
  const { violations, stale } = check(uses, exceptions);
  if (violations.length > 0) {
    console.error("Ambient non-determinism outside src/services. Take an injected service instead (see HUMANS.md, \"Dependency injection\"):");
    for (const { path, line, what, kind } of violations) console.error(`  ${path}:${line}  ${what}  (${kind})`);
  }
  if (stale.length > 0) {
    console.error("Exceptions no longer needed. Remove them from scripts/lint-ambient.exceptions.json:");
    for (const { path, what } of stale) console.error(`  ${path}  ${what}`);
  }
  if (violations.length > 0 || stale.length > 0) process.exit(1);
}
