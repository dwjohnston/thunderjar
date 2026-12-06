// oxlint JS plugin with Thunderjar's own rules. Loaded by `.oxlintrc.json`'s `jsPlugins`.
//
// It's plain JavaScript, not TypeScript: oxlint loads it with Node, which can't strip types in the
// Node version CI uses.
//
// thunderjar/no-ambient-nondeterminism
//   Bans reaching the clock, randomness, env, files, shell, network or stdio directly.
//   Code should take an injected service instead, e.g. `Pick<Dependencies, "clock">`.
//   `.oxlintrc.json` turns it on for src/ and off for the services, the logger, the entry point,
//   test code and the files that violate it today.

/** `Global.property` uses that are ambient, by global and property, with what each reaches. */
const PROPERTIES = {
  Date: { now: "the clock" },
  performance: { now: "the clock" },
  Math: { random: "randomness" },
  crypto: { randomUUID: "randomness", getRandomValues: "randomness" },
  process: {
    env: "env",
    argv: "env",
    cwd: "env",
    stdin: "stdio",
    stdout: "stdio",
    stderr: "stdio",
  },
  Bun: {
    nanoseconds: "the clock",
    sleep: "the clock",
    sleepSync: "the clock",
    randomUUIDv7: "randomness",
    env: "env",
    argv: "env",
    which: "env",
    file: "files",
    write: "files",
    mmap: "files",
    $: "the shell",
    spawn: "the shell",
    spawnSync: "the shell",
    serve: "the network",
    connect: "the network",
    listen: "the network",
    udpSocket: "the network",
    stdin: "stdio",
    stdout: "stdio",
    stderr: "stdio",
  },
};

/** Globals that are ambient on their own, e.g. `fetch(...)`. */
const GLOBALS = {
  setTimeout: "the clock",
  setInterval: "the clock",
  fetch: "the network",
  WebSocket: "the network",
  EventSource: "the network",
  XMLHttpRequest: "the network",
};

/** Named imports from "bun" that are ambient. The same as `Bun.<name>`. */
const BUN_IMPORTS = PROPERTIES.Bun;

/** Modules whose import is ambient as a whole. */
const MODULES = { "bun:sqlite": "files" };

/** Objects whose properties are globals, e.g. `globalThis.fetch`. */
const GLOBAL_OBJECTS = new Set(["globalThis", "window", "self"]);

const message = (what, reaches) => `${what} reaches ${reaches} directly. Take an injected service instead (see src/services).`;

/** Whether `node`, an Identifier, refers to a global, i.e. nothing in scope declares it. */
function isGlobal(context, node) {
  for (let scope = context.sourceCode.getScope(node); scope; scope = scope.upper) {
    const variable = scope.set.get(node.name);
    if (variable && variable.defs.length > 0) return false;
  }
  return true;
}

/** Whether `node`, an Identifier, is read as a value, rather than being a key or a declared name. */
function isRead(node) {
  const parent = node.parent;
  if (parent.type === "MemberExpression" && parent.property === node && !parent.computed) return false;
  if ((parent.type === "Property" || parent.type === "MethodDefinition" || parent.type === "PropertyDefinition") && parent.key === node && !parent.computed) {
    return parent.type === "Property" && parent.shorthand && parent.value === node;
  }
  if (parent.type.startsWith("TS")) return false;
  return true;
}

function propertyName(member) {
  if (!member.computed && member.property.type === "Identifier") return member.property.name;
  if (member.computed && member.property.type === "Literal" && typeof member.property.value === "string") return member.property.value;
  return undefined;
}

const noAmbientNondeterminism = {
  meta: {
    type: "problem",
    docs: { description: "Ban the clock, randomness, env, files, shell, network and stdio, outside injected services." },
  },
  create(context) {
    const report = (node, what, reaches) => context.report({ node, message: message(what, reaches) });

    return {
      MemberExpression(node) {
        if (node.object.type === "MetaProperty" && node.object.meta.name === "import" && propertyName(node) === "env") {
          report(node, "import.meta.env", "env");
          return;
        }
        if (node.object.type !== "Identifier" || !isGlobal(context, node.object)) return;
        const object = node.object.name;
        const property = propertyName(node);
        if (property === undefined) return;
        if (GLOBAL_OBJECTS.has(object) && Object.hasOwn(GLOBALS, property)) {
          report(node, `${object}.${property}`, GLOBALS[property]);
          return;
        }
        if (Object.hasOwn(PROPERTIES, object) && Object.hasOwn(PROPERTIES[object], property)) {
          report(node, `${object}.${property}`, PROPERTIES[object][property]);
        }
      },

      Identifier(node) {
        if (!Object.hasOwn(GLOBALS, node.name) || !isRead(node) || !isGlobal(context, node)) return;
        report(node, node.name, GLOBALS[node.name]);
      },

      "NewExpression, CallExpression"(node) {
        if (node.callee.type !== "Identifier" || node.callee.name !== "Date" || !isGlobal(context, node.callee)) return;
        // `new Date(ms)` only formats a time it's given, but `new Date()` and `Date()` read the clock.
        if (node.type === "CallExpression" || node.arguments.length === 0) report(node, node.type === "CallExpression" ? "Date()" : "new Date()", "the clock");
      },

      ImportDeclaration(node) {
        const source = node.source.value;
        if (Object.hasOwn(MODULES, source)) {
          report(node, `import from "${source}"`, MODULES[source]);
          return;
        }
        if (source !== "bun" || node.importKind === "type") return;
        for (const specifier of node.specifiers) {
          if (specifier.type !== "ImportSpecifier" || specifier.importKind === "type") continue;
          const name = specifier.imported.type === "Identifier" ? specifier.imported.name : specifier.imported.value;
          if (Object.hasOwn(BUN_IMPORTS, name)) report(specifier, `"${name}" from "bun"`, BUN_IMPORTS[name]);
        }
      },
    };
  },
};

export default {
  meta: { name: "thunderjar" },
  rules: { "no-ambient-nondeterminism": noAmbientNondeterminism },
};
