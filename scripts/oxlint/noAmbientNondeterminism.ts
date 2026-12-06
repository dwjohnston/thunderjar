/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Model: claude-opus-5-5
 * Session Id: session_01LCLeLiDEM5mQ2hbv6fEsGg
 * Supervising engineer: Claude <noreply@anthropic.com>
 *
 *
 * Humans: add your notes here
 *
 *
 */

// thunderjar/no-ambient-nondeterminism: code that reaches the outside world (clock, randomness,
// env, files, processes, network, stdio) directly instead of through an injected service.
// See README.md beside this file.
import type { RuleTester } from "oxlint/plugins-dev";

type Rule = Parameters<RuleTester["run"]>[1];
type Context = Parameters<Extract<Rule, { create: unknown }>["create"]>[0];
type Node = Parameters<Context["sourceCode"]["getScope"]>[0];

/** What's banned, by kind. Every entry is reported wherever it appears outside a type. */
type Kind = {
  /** Member accesses, e.g. `Date.now`. `console.*` matches any member of `console`. */
  members?: string[];
  /** Calls of a bare name, e.g. `setTimeout(...)`, but not `clock.setTimeout(...)`. */
  bareCalls?: string[];
  /** `new X(...)`. `X()` means only with no arguments. */
  constructors?: string[];
  /** Value imports from these modules. `import type` is fine. */
  modules?: string[];
  /** Named value imports from "bun", e.g. `import { file } from "bun"`. */
  bunImports?: string[];
  /** Tagged templates whose tag is this name imported from "bun", e.g. `` $`ls` ``. */
  bunTags?: string[];
};

export const KINDS: Record<string, Kind> = {
  clock: {
    members: ["Date.now", "performance.now", "Bun.nanoseconds"],
    constructors: ["Date()"],
  },
  timers: {
    members: ["Bun.sleep", "Bun.sleepSync"],
    bareCalls: ["setTimeout", "setInterval"],
    bunImports: ["sleep", "sleepSync"],
  },
  random: {
    members: ["Math.random", "crypto.randomUUID", "crypto.getRandomValues", "Bun.randomUUIDv7"],
    bareCalls: ["randomUUID", "ulid"],
    bunImports: ["randomUUIDv7"],
  },
  env: {
    members: ["process.env", "Bun.env", "process.cwd", "process.argv", "process.platform", "os.homedir", "os.tmpdir"],
    bunImports: ["env"],
  },
  filesystem: {
    members: ["Bun.file", "Bun.write"],
    constructors: ["Glob"],
    modules: ["fs", "node:fs", "fs/promises", "node:fs/promises"],
    bunImports: ["file", "write"],
  },
  shell: {
    bunTags: ["$"],
  },
  process: {
    members: ["Bun.spawn", "Bun.spawnSync"],
    modules: ["child_process", "node:child_process"],
    bunImports: ["spawn", "spawnSync"],
  },
  "network / db": {
    members: ["Bun.serve"],
    bareCalls: ["fetch"],
    constructors: ["SQL", "Database", "WebSocket"],
    bunImports: ["serve"],
  },
  "stdio / signals": {
    members: ["process.stdout", "process.stderr", "process.stdin", "process.on", "process.exit", "process.kill", "console.*"],
  },
};

/** Looks a name up in each kind's `field`, e.g. `lookup("members", "Date.now")` is "clock". */
function lookup(field: keyof Kind, name: string): string | undefined {
  return Object.keys(KINDS).find((kind) => KINDS[kind]?.[field]?.includes(name));
}

/** `a.b.c` for a chain of plain identifiers, else undefined. */
function dottedPath(node: Node): string | undefined {
  if (node.type === "Identifier") return node.name;
  if (node.type === "MemberExpression" && !node.computed && node.property.type === "Identifier") {
    const object = dottedPath(node.object);
    return object && `${object}.${node.property.name}`;
  }
  return undefined;
}

/** The leftmost identifier of `a.b.c`. */
function root(node: Node): Node {
  return node.type === "MemberExpression" ? root(node.object) : node;
}

export const noAmbientNondeterminism: Rule = {
  meta: {
    type: "problem",
    docs: { description: "Bans ambient non-determinism outside src/services: inject the service instead." },
    messages: {
      ambient: "Ambient non-determinism ({{kind}}): {{what}}. Inject the service from src/services instead (e.g. Clock, Random, Fs), and take it as a dependency.",
    },
    schema: [],
  },
  create(context) {
    /** How `name` is bound where `node` is: an import (with its source and imported name), a local, or a global. */
    function binding(node: Node, name: string): { import?: { source: string; imported: string } } | "local" | "global" {
      for (let scope: ReturnType<typeof context.sourceCode.getScope> | null = context.sourceCode.getScope(node); scope; scope = scope.upper) {
        const variable = scope.set.get(name);
        if (!variable || variable.defs.length === 0) continue;
        const def = variable.defs[0];
        if (def?.type !== "ImportBinding") return "local";
        const declaration = def.parent as { source?: { value?: unknown } } | null;
        const specifier = def.node as { type: string; imported?: { type: string; name?: string; value?: string } };
        const imported =
          specifier.type === "ImportSpecifier" ? (specifier.imported?.name ?? specifier.imported?.value ?? name) : "default";
        return { import: { source: String(declaration?.source?.value), imported } };
      }
      return "global";
    }

    /** Whether `node`, an identifier, is the global or an import, not a local of the same name. */
    const notLocal = (node: Node, name: string) => binding(node, name) !== "local";

    function report(node: Node, kind: string, what: string) {
      context.report({ node, messageId: "ambient", data: { kind, what } });
    }

    return {
      MemberExpression(node) {
        const path = dottedPath(node);
        const head = root(node);
        if (!path || head.type !== "Identifier" || !notLocal(head, head.name)) return;
        const kind = lookup("members", path) ?? (path.split(".").length === 2 ? lookup("members", `${head.name}.*`) : undefined);
        if (kind) report(node, kind, `\`${path}\``);
      },
      CallExpression(node) {
        if (node.callee.type !== "Identifier" || !notLocal(node.callee, node.callee.name)) return;
        const kind = lookup("bareCalls", node.callee.name);
        if (kind) report(node, kind, `\`${node.callee.name}()\``);
      },
      NewExpression(node) {
        if (node.callee.type !== "Identifier" || !notLocal(node.callee, node.callee.name)) return;
        const name = node.callee.name;
        const kind = lookup("constructors", name) ?? (node.arguments.length === 0 ? lookup("constructors", `${name}()`) : undefined);
        if (kind) report(node, kind, `\`new ${name}(${node.arguments.length > 0 ? "..." : ""})\``);
      },
      ImportDeclaration(node) {
        if (node.importKind === "type") return;
        const values = node.specifiers.filter((s) => !(s.type === "ImportSpecifier" && s.importKind === "type"));
        if (node.specifiers.length > 0 && values.length === 0) return;
        const source = String(node.source.value);
        const kind = lookup("modules", source);
        if (kind) return report(node, kind, `an import from "${source}"`);
        if (source !== "bun") return;
        for (const specifier of values) {
          if (specifier.type !== "ImportSpecifier") continue;
          const name = specifier.imported.type === "Identifier" ? specifier.imported.name : String(specifier.imported.value);
          const bunKind = lookup("bunImports", name);
          if (bunKind) report(specifier, bunKind, `\`${name}\` imported from "bun"`);
        }
      },
      ImportExpression(node) {
        if (node.source.type !== "Literal") return;
        const source = String(node.source.value);
        const kind = lookup("modules", source);
        if (kind) report(node, kind, `\`import("${source}")\``);
      },
      TaggedTemplateExpression(node) {
        if (node.tag.type !== "Identifier") return;
        const bound = binding(node.tag, node.tag.name);
        if (typeof bound !== "object" || bound.import?.source !== "bun") return;
        const kind = lookup("bunTags", bound.import.imported);
        if (kind) report(node, kind, `a \`${bound.import.imported}\` template, imported from "bun"`);
      },
    };
  },
};
