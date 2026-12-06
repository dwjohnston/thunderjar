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

// The rules for ambient non-determinism: code that reaches the outside world (clock, randomness,
// env, files, processes, network, stdio) directly instead of through an injected service.
// See README.md beside this file.

export type Rule = {
  kind: string;
  patterns: RegExp[];
  /** Only check `patterns` in a source that matches this, e.g. one that imports `$` from "bun". */
  onlyIfSource?: RegExp;
};

export const RULES: Rule[] = [
  {
    kind: "clock",
    // No `(`: a reference counts too, e.g. `now = Date.now` as a default.
    patterns: [/\bDate\.now\b/, /\bnew Date\(\s*\)/, /\bperformance\.now\b/, /\bBun\.nanoseconds\b/],
  },
  {
    kind: "timers",
    // Bare calls only: `clock.setTimeout(` is an injected service.
    patterns: [/(?<![.\w$])setTimeout\(/, /(?<![.\w$])setInterval\(/, /\bBun\.sleep(Sync)?\(/],
  },
  {
    kind: "random",
    patterns: [
      /\bMath\.random\b/,
      /\bcrypto\.(randomUUID|getRandomValues)\(/,
      /(?<![.\w$])randomUUID\(/,
      /(?<![.\w$])ulid\(\)/,
      /\bBun\.randomUUIDv7\(/,
    ],
  },
  {
    kind: "env",
    patterns: [
      /\bprocess\.env\b/,
      /\bBun\.env\b/,
      /\bprocess\.cwd\(/,
      /\bprocess\.argv\b/,
      /\bos\.(homedir|tmpdir)\(/,
      /\bprocess\.platform\b/,
    ],
  },
  {
    kind: "filesystem",
    patterns: [/\bBun\.(file|write)\(/, /\bnew Glob\(/, /\bfrom\s*["'](node:)?fs(\/\w+)?["']/],
  },
  {
    kind: "shell",
    // `$` followed by a backtick: Bun's shell, but only where `$` is imported from "bun".
    // `\$` in a regex has a backslash before it, so it isn't matched.
    patterns: [/(^|[\s=(,!])(await\s+)?\$`/],
    onlyIfSource: /import\s*\{[^}]*(?<![\w$])\$(?![\w$])[^}]*\}\s*from\s*["']bun["']/,
  },
  {
    kind: "process",
    patterns: [/\bBun\.spawn(Sync)?\(/, /\bfrom\s*["']node:child_process["']/],
  },
  {
    kind: "network / db",
    // A bare `fetch(` only: `http.fetch(` is an injected service.
    patterns: [/(?<![.\w$])fetch\(/, /\b(globalThis|window|self)\.fetch\b/, /\bnew SQL\(/, /\bnew Database\(/, /\bBun\.serve\(/, /\bnew WebSocket\(/],
  },
  {
    kind: "stdio / signals",
    patterns: [
      /\bprocess\.(stdout|stderr|stdin)\b/,
      /\bprocess\.on\(/,
      /\bprocess\.exit\(/,
      /\bprocess\.kill\(/,
      /\bconsole\.\w+\(/,
    ],
  },
];

export type Violation = { path: string; line: number; kind: string; text: string };

/** Whether the check applies to `path`, relative to the repo root. */
export function inScope(path: string): boolean {
  if (!/^src\/.*\.tsx?$/.test(path)) return false;
  if (path.startsWith("src/gauntlet/")) return false;
  // Exempt: the services, the logger and the composition root.
  if (path.startsWith("src/services/") || path.startsWith("src/log/") || path === "src/main.ts" || path === "src/measureTesting/index.ts" || path === "src/cli/commands/view/app/main.tsx") return false;
  // Test code.
  if (/\.(test|stories)\.tsx?$/.test(path)) return false;
  if (/\.(humans|comprehensive)\./.test(path)) return false;
  if (path.endsWith("TestSupport.ts")) return false;
  if (path.startsWith("src/testing/")) return false;
  if (/\/(fixtures|test)\//.test(path)) return false;
  return true;
}

/** Blanks out comments, keeping line numbers. */
export function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
}

/** One violation per line and kind in `source`. */
export function violations(path: string, source: string, rules: Rule[] = RULES): Violation[] {
  const stripped = stripComments(source);
  const raw = source.split("\n");
  const found: Violation[] = [];
  stripped.split("\n").forEach((line, i) => {
    for (const rule of rules) {
      if (rule.onlyIfSource && !rule.onlyIfSource.test(stripped)) continue;
      if (rule.patterns.some((p) => p.test(line))) {
        found.push({ path, line: i + 1, kind: rule.kind, text: (raw[i] ?? "").trim() });
      }
    }
  });
  return found;
}

/**
 * Synchronous IO: banned everywhere in src/, the services included. `bun:sqlite` has no
 * asynchronous API, so the SQLite store is the one exception.
 */
export const SYNC_RULE: Rule = {
  kind: "synchronous IO",
  patterns: [/\b(scan|spawn|readFile|writeFile|exists|stat|lstat|mkdir|readdir|rm|unlink|copyFile|rename|exec|execFile|sleep|appendFile|realpath|access)Sync\(/, /(?<![.\w$])require\(/],
};

/** Whether the synchronous IO rule applies to `path`: all of src/ but test code and src/gauntlet. */
export function inSyncScope(path: string): boolean {
  if (!/^src\/.*\.tsx?$/.test(path) || path.startsWith("src/gauntlet/")) return false;
  if (/\.(test|stories)\.tsx?$/.test(path) || path.endsWith("TestSupport.ts") || path.startsWith("src/testing/") || /\/(fixtures|test|testing)\//.test(path)) return false;
  return true;
}
