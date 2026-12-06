// An oxlint JS plugin with Thunderjar's own rules. Loaded by `.oxlintrc.json`'s `jsPlugins`.
//
// no-ambient-nondeterminism
//   Bans reaching the clock, randomness, env, files, shell, network or stdio directly.
//   Code should take an injected service instead (Clock, Random, Env, Fs, Docker, Io...).
//   e.g.
//     Date.now()                 // ❌ take a Clock
//     import { $ } from "bun"    // ❌ take a service that runs the command
//   `.oxlintrc.json` turns it on for src/, then off for:
//     - services, the logger, the CLI entry point, tests and test helpers
//     - the files that violated it when the rule was added (the last override). Shrink that list,
//       don't grow it.

/** `Bun.<name>`, or `import { <name> } from "bun"`, and what it reaches. */
const BUN_MEMBERS = {
  $: "the shell",
  spawn: "the shell",
  spawnSync: "the shell",
  file: "files",
  write: "files",
  stdin: "stdio",
  stdout: "stdio",
  stderr: "stdio",
  env: "env",
  argv: "env",
  serve: "the network",
  connect: "the network",
  listen: "the network",
  udpSocket: "the network",
  sleep: "the clock",
  sleepSync: "the clock",
  nanoseconds: "the clock",
  randomUUIDv7: "randomness",
};

/** Modules whose import reaches the outside world. Named imports from "bun" are checked separately. */
const MODULES = { "bun:sqlite": "files" };

/** `<object>.<property>` that reaches the outside world. */
const PROPERTIES = {
  "Date.now": "the clock",
  "performance.now": "the clock",
  "Math.random": "randomness",
  "crypto.randomUUID": "randomness",
  "crypto.getRandomValues": "randomness",
  "import.meta.env": "env",
};

/** Globals that reach the outside world wherever they're used. */
const GLOBALS = {
  process: "env, stdio and signals",
  fetch: "the network",
  WebSocket: "the network",
  XMLHttpRequest: "the network",
  setTimeout: "the clock",
  setInterval: "the clock",
};

const message = (what, reaches) => `${what} reaches ${reaches} directly. Take an injected service instead.`;

/** Whether `name` at `node` is the global, not a local binding. */
function isGlobal(context, node, name) {
  let scope = context.sourceCode.getScope(node);
  for (; scope; scope = scope.upper) {
    const variable = scope.set.get(name);
    if (variable && variable.defs.length > 0) return false;
  }
  return true;
}

function propertyName(member) {
  if (!member.computed && member.property.type === "Identifier") return member.property.name;
  if (member.property.type === "Literal" && typeof member.property.value === "string") return member.property.value;
  return undefined;
}

const noAmbientNondeterminism = {
  meta: {
    type: "problem",
    docs: { description: "Ban reaching the clock, randomness, env, files, shell, network or stdio without an injected service." },
  },
  create(context) {
    const report = (node, what, reaches) => context.report({ node, message: message(what, reaches) });
    return {
      ImportDeclaration(node) {
        const source = node.source.value;
        if (node.importKind === "type") return;
        if (MODULES[source]) return report(node, `"${source}"`, MODULES[source]);
        if (source !== "bun") return;
        for (const spec of node.specifiers) {
          if (spec.type !== "ImportSpecifier" || spec.importKind === "type") continue;
          const name = spec.imported.type === "Identifier" ? spec.imported.name : spec.imported.value;
          if (BUN_MEMBERS[name]) report(spec, `\`${name}\` from "bun"`, BUN_MEMBERS[name]);
        }
      },
      MemberExpression(node) {
        const property = propertyName(node);
        if (property === undefined) return;
        if (node.object.type === "MetaProperty") {
          const key = `import.meta.${property}`;
          if (PROPERTIES[key]) report(node, `\`${key}\``, PROPERTIES[key]);
          return;
        }
        if (node.object.type !== "Identifier") return;
        const object = node.object.name;
        if ((object === "globalThis" || object === "window") && GLOBALS[property] && isGlobal(context, node, object)) {
          return report(node, `\`${object}.${property}\``, GLOBALS[property]);
        }
        if (object === "Bun" && BUN_MEMBERS[property] && isGlobal(context, node, "Bun")) {
          return report(node, `\`Bun.${property}\``, BUN_MEMBERS[property]);
        }
        const key = `${object}.${property}`;
        if (PROPERTIES[key] && isGlobal(context, node, object)) report(node, `\`${key}\``, PROPERTIES[key]);
      },
      NewExpression(node) {
        if (node.callee.type === "Identifier" && node.callee.name === "Date" && node.arguments.length === 0 && isGlobal(context, node, "Date")) {
          report(node, "`new Date()`", "the clock");
        }
      },
      CallExpression(node) {
        if (node.callee.type === "Identifier" && node.callee.name === "Date" && isGlobal(context, node, "Date")) {
          report(node, "`Date()`", "the clock");
        }
      },
      Identifier(node) {
        const reaches = GLOBALS[node.name];
        if (!reaches) return;
        const parent = node.parent;
        // Only a reference: not a property name, an object key, a declaration or a type.
        if (parent.type === "MemberExpression" && parent.property === node && !parent.computed) return;
        if ((parent.type === "Property" || parent.type === "MethodDefinition" || parent.type === "PropertyDefinition") && parent.key === node && !parent.computed) return;
        if (parent.type.startsWith("TS") && parent.type !== "TSAsExpression" && parent.type !== "TSNonNullExpression" && parent.type !== "TSSatisfiesExpression") return;
        if (parent.type === "ImportSpecifier" || parent.type === "ExportSpecifier") return;
        if (!isGlobal(context, node, node.name)) return;
        report(node, `\`${node.name}\``, reaches);
      },
    };
  },
};

export default {
  meta: { name: "thunderjar" },
  rules: { "no-ambient-nondeterminism": noAmbientNondeterminism },
};
