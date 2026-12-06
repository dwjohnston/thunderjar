#!/usr/bin/env bun
// Fails when code in src/ reaches ambient non-determinism directly: the clock, randomness, env, files,
// shell, network or stdio. Such code should take the injected service instead (see src/services/HUMANS.md).
//
//   bun scripts/lint-ambient.ts
//
// Not checked: src/services, src/log, src/cli/index.ts (the composition root and the services themselves),
// test code (*.test.ts, src/testing, src/measureTesting), and src/gauntlet (not Thunderjar code).
//
// Files that violate today are listed in `EXCEPTIONS`, per kind, so lint passes now and fails on new
// violations. Shrink the list as files move to services; don't add to it for new code.
import { parseSync } from "oxc-parser";
import { $ } from "bun";

const REPO_ROOT = Bun.fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "");

export const KINDS = ["clock", "randomness", "env", "files", "shell", "network", "stdio"] as const;
export type Kind = (typeof KINDS)[number];

/** Member paths, e.g. `Date.now`, that reach each kind. A call or read of one is a violation. */
const MEMBERS: Record<string, Kind> = {
  "Date.now": "clock",
  "performance.now": "clock",
  "Bun.nanoseconds": "clock",
  "Math.random": "randomness",
  "crypto.randomUUID": "randomness",
  "crypto.getRandomValues": "randomness",
  "Bun.randomUUIDv7": "randomness",
  "process.env": "env",
  "process.argv": "env",
  "process.cwd": "env",
  "Bun.env": "env",
  "Bun.file": "files",
  "Bun.write": "files",
  "Bun.Glob": "files",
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
};

/** Globals that reach a kind when called or constructed, e.g. `fetch(url)`. */
const GLOBALS: Record<string, Kind> = { fetch: "network", WebSocket: "network" };

/** Named imports from `bun` that reach a kind, e.g. `import { file } from "bun"`. */
const BUN_IMPORTS: Record<string, Kind> = {
  file: "files",
  write: "files",
  Glob: "files",
  spawn: "shell",
  spawnSync: "shell",
  $: "shell",
  serve: "network",
  env: "env",
  stdin: "stdio",
  stdout: "stdio",
  stderr: "stdio",
  nanoseconds: "clock",
  randomUUIDv7: "randomness",
};

/** Node modules, imported bare (the `node:` form is banned by oxlint), that reach a kind. */
const MODULES: Record<string, Kind> = {
  fs: "files",
  "fs/promises": "files",
  child_process: "shell",
  net: "network",
  http: "network",
  https: "network",
  tls: "network",
  dns: "network",
  dgram: "network",
  crypto: "randomness",
  os: "env",
  readline: "stdio",
};

/**
 * Kinds already reached directly by a file, which lint allows for now. Each entry should be removed
 * as the file moves to an injected service.
 */
export const EXCEPTIONS: Record<string, Kind[]> = {
  "src/capture/adapters.ts": ["env", "shell"],
  "src/capture/capture.ts": ["clock", "env"],
  "src/capture/files.ts": ["clock", "files"],
  "src/capture/git.ts": ["env", "files", "randomness", "shell"],
  "src/capture/purge.ts": ["clock"],
  "src/cli/colour.ts": ["env"],
  "src/cli/commands/capture/capture.ts": ["env"],
  "src/cli/commands/capture/hook.ts": ["env", "stdio"],
  "src/cli/commands/capture/install.ts": ["files"],
  "src/cli/commands/capture/sampleRepoImage.ts": ["files", "shell"],
  "src/cli/commands/checkout/checkout.ts": ["env"],
  "src/cli/commands/db/db.ts": ["env"],
  "src/cli/commands/doctor/doctor.ts": ["env"],
  "src/cli/commands/executions/executions.ts": ["env"],
  "src/cli/commands/generate/generate.ts": ["env"],
  "src/cli/commands/generate/parameterNames.ts": ["files"],
  "src/cli/commands/init/init.ts": ["env", "files", "shell"],
  "src/cli/commands/purge/capture.ts": ["clock", "env", "stdio"],
  "src/cli/commands/purge/purge.ts": ["clock", "env", "shell", "stdio"],
  "src/cli/commands/remeasure/remeasure.ts": ["clock", "env"],
  "src/cli/commands/rescore/rescore.ts": ["clock", "env"],
  "src/cli/commands/run/runTestSupport.ts": ["env", "files", "randomness", "shell"],
  "src/cli/commands/show/show.ts": ["env"],
  "src/cli/commands/view/app/dataSource.ts": ["clock", "network"],
  "src/cli/commands/view/app/main.tsx": ["network"],
  "src/cli/commands/view/view.ts": ["env", "network"],
  "src/cli/confirm.ts": ["stdio"],
  "src/cli/dataDir.ts": ["env"],
  "src/cli/liveRows.ts": ["clock"],
  "src/cli/output.ts": ["stdio"],
  "src/cli/program.ts": ["clock", "env"],
  "src/cli/textOutput.ts": ["stdio"],
  "src/cli/waitingLine.ts": ["clock"],
  "src/config/loader.ts": ["files"],
  "src/config/measurements.ts": ["files"],
  "src/config/projectConfig.ts": ["env"],
  "src/config/requiredEnv.ts": ["env"],
  "src/config/taskDescription.ts": ["files"],
  "src/config/testCase.ts": ["files"],
  "src/docker/docker.ts": ["clock", "env", "files", "randomness", "shell"],
  "src/docker/localImages.ts": ["shell"],
  "src/docker/registry.ts": ["env", "files", "network", "shell"],
  "src/docker/shellSession.ts": ["clock", "env", "shell"],
  "src/execution/checkout.ts": ["files", "randomness", "shell"],
  "src/execution/hashPermutations.ts": ["files", "shell"],
  "src/execution/measure.ts": ["clock"],
  "src/execution/measurementContext.ts": ["files"],
  "src/execution/prerunBuilds.ts": ["env", "files", "randomness", "shell"],
  "src/execution/purge.ts": ["clock"],
  "src/execution/runtimeHooks.ts": ["env", "shell"],
  "src/execution/runtimeProbe.ts": ["env", "files", "randomness"],
  "src/execution/secretSearch.ts": ["clock", "env"],
  "src/execution/timings.ts": ["clock"],
  "src/execution/ulid.ts": ["clock", "randomness"],
  "src/instruments/bunTestFile/bunTestFile.ts": ["files"],
  "src/instruments/fileRead/fileRead.ts": ["files"],
  "src/instruments/filesChanged/filesChanged.ts": ["files"],
};

export interface AmbientUse {
  path: string;
  line: number;
  kind: Kind;
  what: string;
}

type Node = { type: string; start?: number; [key: string]: unknown };

const isNode = (value: unknown): value is Node => typeof value === "object" && value !== null && typeof (value as Node).type === "string";

/** `a.b.c` for an identifier or a non-computed member chain, else undefined. */
function dotted(node: unknown): string | undefined {
  if (!isNode(node)) return undefined;
  if (node.type === "Identifier") return node.name as string;
  if (node.type === "MemberExpression" && !node.computed) {
    const object = dotted(node.object);
    const property = node.property as Node;
    return object === undefined ? undefined : `${object}.${property.name as string}`;
  }
  return undefined;
}

/** Every node in `root`, depth first. */
function* walk(root: Node): Generator<Node> {
  yield root;
  for (const value of Object.values(root)) {
    const children = Array.isArray(value) ? value : [value];
    for (const child of children) if (isNode(child)) yield* walk(child);
  }
}

const lineOf = (source: string, offset: number) => source.slice(0, offset).split("\n").length;

/** Each direct use of ambient non-determinism in `source`. Paths outside the lint's scope aren't checked by the caller. */
export function ambientUses(path: string, source: string): AmbientUse[] {
  const { program } = parseSync(path, source);
  const uses: AmbientUse[] = [];
  const add = (node: Node, kind: Kind, what: string) => uses.push({ path, line: lineOf(source, node.start ?? 0), kind, what });

  // Names bound to `bun` or to a node module, so their use can be found by name.
  const bunNames = new Map<string, { kind: Kind; what: string }>();
  for (const node of walk(program as unknown as Node)) {
    if (node.type !== "ImportDeclaration") continue;
    const from = (node.source as { value: string }).value;
    if (from === "bun") {
      for (const specifier of (node.specifiers as Node[]) ?? []) {
        if (specifier.type !== "ImportSpecifier") continue;
        const imported = ((specifier.imported as { name?: string; value?: string }).name ?? (specifier.imported as { value?: string }).value) as string;
        const kind = BUN_IMPORTS[imported];
        const local = (specifier.local as { name: string }).name;
        if (kind) bunNames.set(local, { kind, what: `${local} from "bun"` });
      }
    }
    const moduleKind = MODULES[from];
    if (moduleKind) add(node, moduleKind, `import from "${from}"`);
  }

  for (const node of walk(program as unknown as Node)) {
    switch (node.type) {
      case "MemberExpression": {
        const path = dotted(node);
        const kind = path && MEMBERS[path];
        if (kind) add(node, kind, path!);
        break;
      }
      case "CallExpression": {
        const callee = node.callee as Node;
        if (callee.type === "Identifier" && GLOBALS[callee.name as string]) add(node, GLOBALS[callee.name as string]!, `${callee.name as string}()`);
        const bound = callee.type === "Identifier" ? bunNames.get(callee.name as string) : undefined;
        if (bound) add(node, bound.kind, bound.what);
        break;
      }
      case "NewExpression": {
        const callee = node.callee as Node;
        if (callee.type === "Identifier" && GLOBALS[callee.name as string]) add(node, GLOBALS[callee.name as string]!, `new ${callee.name as string}()`);
        // `new Date()` reads the clock; `new Date(x)` doesn't.
        if (callee.type === "Identifier" && callee.name === "Date" && (node.arguments as unknown[]).length === 0) add(node, "clock", "new Date()");
        break;
      }
      case "TaggedTemplateExpression": {
        const tag = node.tag as Node;
        const bound = tag.type === "Identifier" ? bunNames.get(tag.name as string) : undefined;
        if (bound) add(node, bound.kind, bound.what);
        break;
      }
    }
  }
  return uses;
}

/** Whether lint checks `path`: source under src/, outside the services, the logger, the entry point and test code. */
export function isChecked(path: string): boolean {
  if (!path.startsWith("src/") || !/\.tsx?$/.test(path)) return false;
  if (path.startsWith("src/gauntlet/") || path.startsWith("src/services/") || path.startsWith("src/log/")) return false;
  if (path.startsWith("src/testing/") || path.startsWith("src/measureTesting/")) return false;
  if (path === "src/cli/index.ts" || /\.test\.tsx?$/.test(path)) return false;
  return true;
}

/** The uses in `path` that aren't excepted for their kind. */
export function unexcepted(path: string, source: string, exceptions: Record<string, Kind[]> = EXCEPTIONS): AmbientUse[] {
  if (!isChecked(path)) return [];
  const allowed = exceptions[path] ?? [];
  return ambientUses(path, source).filter((use) => !allowed.includes(use.kind));
}

if (import.meta.main) {
  const out = await $`git ls-files --cached --others --exclude-standard -- 'src/*.ts' 'src/*.tsx' 'src/**/*.ts' 'src/**/*.tsx'`.cwd(REPO_ROOT).text();
  const paths = out.split("\n").filter((p) => p && isChecked(p));
  const bad = (await Promise.all(paths.map(async (p) => unexcepted(p, await Bun.file(`${REPO_ROOT}/${p}`).text())))).flat();
  if (bad.length > 0) {
    console.error("Ambient non-determinism in src/. Take an injected service instead (see src/services/HUMANS.md):");
    for (const { path, line, kind, what } of bad) console.error(`  ${path}:${line}  ${kind}: ${what}`);
    process.exit(1);
  }
}
