#!/usr/bin/env bun
// Fails when src/ code reaches the clock, randomness, env, files, shell, network or stdio directly.
// It should take an injected service (src/services) instead. See HUMANS.md, "Dependency injection".
//
//   bun scripts/lint-ambient.ts
//
// Exempt: src/services, src/log, src/cli/index.ts, src/gauntlet, test code, and the files in
// scripts/lint-ambient.exceptions.txt (those violate today; delete a line once the file is fixed).
import { $ } from "bun";

const REPO_ROOT = Bun.fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "");

export type Kind = "clock" | "random" | "env" | "files" | "shell" | "network" | "stdio";

const PATTERNS: { kind: Kind; regex: RegExp }[] = [
  { kind: "clock", regex: /\bDate\.now\s*\(|\bnew Date\s*\(\s*\)|\bperformance\.now\s*\(|\bBun\.nanoseconds\s*\(|\b(setTimeout|setInterval)\s*\(|\bBun\.sleep(Sync)?\s*\(/ },
  { kind: "random", regex: /\bMath\.random\s*\(|\bcrypto\.(randomUUID|getRandomValues|randomInt)\s*\(|\bBun\.randomUUIDv7\s*\(|\brandomUUID\s*\(/ },
  { kind: "env", regex: /\bprocess\.env\b|\bBun\.env\b|\bimport\.meta\.env\b/ },
  { kind: "files", regex: /\bBun\.(file|write|Glob)\b|\bnew Glob\s*\(|\bprocess\.cwd\s*\(/ },
  { kind: "shell", regex: /\bBun\.(\$|spawn|spawnSync)\b|(?<![\w.])\$`|(?<![\w.])\$\.(cwd|env|nothrow|throws)\b|(?<![\w.])\$\s*\(/ },
  { kind: "network", regex: /(?<![\w.])fetch\s*\(|\bBun\.(serve|connect|listen)\s*\(|\bnew (WebSocket|EventSource)\s*\(/ },
  { kind: "stdio", regex: /\bprocess\.(stdout|stderr|stdin)\b|\bconsole\.\w+|\bprocess\.exit\s*\(/ },
];

/** Names that, imported from "bun", reach the outside world directly. */
const BUN_IMPORTS: Record<string, Kind> = {
  file: "files", write: "files", Glob: "files", $: "shell", spawn: "shell", spawnSync: "shell",
  sleep: "clock", sleepSync: "clock", nanoseconds: "clock", env: "env", serve: "network", fetch: "network", randomUUIDv7: "random",
};

export function isExempt(path: string): boolean {
  if (!path.startsWith("src/")) return true;
  if (path.startsWith("src/gauntlet/") || path.startsWith("src/services/") || path.startsWith("src/log/")) return true;
  if (path === "src/cli/index.ts") return true;
  if (/\.test\.[cm]?[jt]sx?$/.test(path) || /\.humans\./.test(path)) return true;
  if (/(^|\/)(testing|measureTesting)\//.test(path)) return true;
  return !/\.[cm]?[jt]sx?$/.test(path);
}

/** Drops comments and string-literal contents roughly: enough to avoid flagging prose. */
function stripLine(line: string): string {
  return line.replace(/\/\/.*$/, "").replace(/^\s*\*.*$/, "").replace(/\/\*.*?\*\//g, "");
}

export function ambientUses(path: string, source: string): { path: string; line: number; kind: Kind; text: string }[] {
  if (isExempt(path)) return [];
  const found: { path: string; line: number; kind: Kind; text: string }[] = [];
  source.split("\n").forEach((raw, i) => {
    const text = stripLine(raw);
    for (const { kind, regex } of PATTERNS) if (regex.test(text)) found.push({ path, line: i + 1, kind, text: raw.trim() });
    const imp = /import\s*(?:type\s+)?\{([^}]*)\}\s*from\s*["']bun["']/.exec(text);
    if (imp && !/import\s+type/.test(text)) {
      for (const part of imp[1]!.split(",")) {
        const name = part.trim().split(/\s+as\s+/)[0]!;
        const kind = BUN_IMPORTS[name];
        if (kind) found.push({ path, line: i + 1, kind, text: raw.trim() });
      }
    }
  });
  return found;
}

if (import.meta.main) {
  const exceptionsPath = `${REPO_ROOT}/scripts/lint-ambient.exceptions.txt`;
  const exceptions = new Set(
    (await Bun.file(exceptionsPath).text()).split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#")),
  );
  const out = await $`git ls-files --cached --others --exclude-standard -- src`.cwd(REPO_ROOT).text();
  const paths = out.split("\n").filter((p) => p && !isExempt(p));
  const uses = (await Promise.all(paths.map(async (p) => ambientUses(p, await Bun.file(`${REPO_ROOT}/${p}`).text())))).flat();

  if (process.argv.includes("--update")) {
    const files = [...new Set(uses.map((u) => u.path))].sort();
    const header = "# Files that reach the clock, randomness, env, files, shell, network or stdio directly.\n# Fix one, then delete its line. Don't add new ones. Regenerate with: bun scripts/lint-ambient.ts --update\n";
    await Bun.write(exceptionsPath, header + files.join("\n") + "\n");
    process.stdout.write(`${files.length} files listed\n`);
    process.exit(0);
  }

  const bad = uses.filter((u) => !exceptions.has(u.path));
  const clean = [...exceptions].filter((p) => !uses.some((u) => u.path === p));
  if (bad.length > 0) {
    console.error("Ambient non-determinism outside src/services. Take an injected service instead (HUMANS.md, Dependency injection):");
    for (const { path, line, kind, text } of bad) console.error(`  ${path}:${line}  [${kind}] ${text}`);
    process.exit(1);
  }
  if (clean.length > 0) {
    console.error("These files no longer violate. Delete them from scripts/lint-ambient.exceptions.txt:");
    for (const p of clean) console.error(`  ${p}`);
    process.exit(1);
  }
}
