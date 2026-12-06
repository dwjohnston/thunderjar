#!/usr/bin/env bun
// Fails when src/ code reaches the clock, randomness, env, files, shell, network or stdio directly.
// Take an injected service instead (see src/services). Exempt: src/services, src/log, src/cli/index.ts,
// src/gauntlet, and test code. Files that violated before this rule are listed in scripts/lint-ambient.exceptions.txt.
//
//   bun scripts/lint-ambient.ts
import { $ } from "bun";

const REPO_ROOT = Bun.fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "");
const EXCEPTIONS_PATH = "scripts/lint-ambient.exceptions.txt";

const RULES: { name: string; pattern: RegExp }[] = [
  { name: "clock", pattern: /\bDate\.now\s*\(|\bnew Date\s*\(\s*\)|\bperformance\.now\s*\(|\bBun\.(sleep|nanoseconds)\b|\b(setTimeout|setInterval)\s*\(/ },
  { name: "randomness", pattern: /\bMath\.random\s*\(|\bcrypto\.(randomUUID|getRandomValues|randomBytes)\b|\bBun\.randomUUIDv[47]\b/ },
  { name: "env", pattern: /\bprocess\.env\b|\bBun\.env\b|\bimport\.meta\.env\b/ },
  { name: "files", pattern: /\bBun\.(file|write|glob|Glob)\b|\bnew Bun\.Glob\b|\bimport\s*\{[^}]*\b(file|write|Glob)\b[^}]*\}\s*from\s*"bun"/ },
  { name: "shell", pattern: /\bBun\.(spawn|spawnSync|\$)\b|\bimport\s*\{[^}]*(\$|\bspawn(Sync)?\b)[^}]*\}\s*from\s*"bun"/ },
  { name: "network", pattern: /(?<![.\w])fetch\s*\(|\bBun\.(serve|connect|listen)\b|\bnew WebSocket\b/ },
  { name: "stdio", pattern: /\bprocess\.(stdout|stderr|stdin)\b|\bBun\.(stdout|stderr|stdin)\b/ },
];

export function isCheckedPath(path: string): boolean {
  if (!/^src\/.*\.tsx?$/.test(path)) return false;
  if (/^src\/(services|log|gauntlet)\//.test(path) || path === "src/cli/index.ts") return false;
  if (/\.(test|stories)\.tsx?$/.test(path) || /\.humans\./.test(path)) return false;
  if (/(^|\/)(testing|__tests__)\//.test(path)) return false;
  return true;
}

/** Each ambient use in `source`, as `{ line, rule }`. Comment-only lines are skipped. */
export function ambientUses(source: string): { line: number; rule: string; text: string }[] {
  return source.split("\n").flatMap((text, i) => {
    if (/^\s*(\/\/|\*|\/\*)/.test(text)) return [];
    return RULES.filter((r) => r.pattern.test(text)).map((r) => ({ line: i + 1, rule: r.name, text: text.trim() }));
  });
}

if (import.meta.main) {
  const write = process.argv.includes("--write-exceptions");
  const out = await $`git ls-files --cached --others --exclude-standard -- src`.cwd(REPO_ROOT).text();
  const paths = out.split("\n").filter(isCheckedPath);
  const violations = (
    await Promise.all(paths.map(async (p) => ({ path: p, uses: ambientUses(await Bun.file(`${REPO_ROOT}/${p}`).text()) })))
  ).filter((v) => v.uses.length > 0);

  if (write) {
    await Bun.write(`${REPO_ROOT}/${EXCEPTIONS_PATH}`, violations.map((v) => v.path).join("\n") + "\n");
    process.stdout.write(`Wrote ${violations.length} exceptions to ${EXCEPTIONS_PATH}\n`);
    process.exit(0);
  }

  const exceptions = new Set((await Bun.file(`${REPO_ROOT}/${EXCEPTIONS_PATH}`).text()).split("\n").filter(Boolean));
  const bad = violations.filter((v) => !exceptions.has(v.path));
  const stale = [...exceptions].filter((p) => !violations.some((v) => v.path === p));
  if (bad.length > 0) {
    console.error("Ambient non-determinism outside src/services. Take an injected service instead:");
    for (const { path, uses } of bad) for (const u of uses) console.error(`  ${path}:${u.line}  [${u.rule}] ${u.text}`);
  }
  if (stale.length > 0) {
    console.error(`Remove these from ${EXCEPTIONS_PATH}, they no longer violate:`);
    for (const p of stale) console.error(`  ${p}`);
  }
  if (bad.length > 0 || stale.length > 0) process.exit(1);
}
