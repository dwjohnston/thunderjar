#!/usr/bin/env bun
/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Session Id: session_01LCLeLhW7p3Zf3iMZbeL7t9
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

// Fails when a file in src/ imports from a layer it may not. See README.md beside this file.
//
//   bun scripts/layers/check.ts
import { $ } from "bun";
import { violations } from "./rules.ts";

const REPO_ROOT = Bun.fileURLToPath(new URL("../..", import.meta.url)).replace(/\/$/, "");

if (import.meta.main) {
  const paths = (await $`git ls-files --cached --others --exclude-standard src`.cwd(REPO_ROOT).text()).split("\n").filter(Boolean);
  const found = [];
  for (const path of paths) {
    const file = Bun.file(`${REPO_ROOT}/${path}`);
    if (!(await file.exists())) continue;
    found.push(...violations(path, await file.text()));
  }
  if (found.length > 0) {
    console.error("Imports across layers that src/ doesn't allow. See scripts/layers/README.md:");
    for (const { path, line, message } of found) console.error(`  ${path}:${line}  ${message}`);
    console.error(`${found.length} in ${new Set(found.map(({ path }) => path)).size} files`);
    process.exit(1);
  }
}
