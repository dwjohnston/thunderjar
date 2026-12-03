#!/usr/bin/env bun
// AI-generated script. Review before relying on it.
//
// Reruns scripts/docs-data.ts whenever what it reads changes: the `@docs` comments in
// src/api, src/helpers and src/instruments, the docgen that renders them, and the CLI's commands. `bun --watch`
// isn't enough: docs-data.ts reads declarations.ts as text, so bun never sees it as a dependency.
//
//   bun scripts/docs-data-watch.ts
// oxlint-disable-next-line no-restricted-imports -- Bun has no file watcher of its own: node:fs is how it watches.
import { watch } from "node:fs";

const ROOT = Bun.fileURLToPath(new URL("..", import.meta.url));
const WATCHED = ["src/api", "src/helpers", "src/instruments", "scripts/docgen.ts", "scripts/docs-data.ts", "src/cli"];

let running = false;
let again = false;

async function regenerate(): Promise<void> {
  if (running) {
    again = true;
    return;
  }
  running = true;
  // A fresh process each time, so changed modules are imported anew.
  await Bun.spawn(["bun", "scripts/docs-data.ts"], { cwd: ROOT, stdout: "inherit", stderr: "inherit" }).exited;
  running = false;
  if (again) {
    again = false;
    await regenerate();
  }
}

let timer: ReturnType<typeof setTimeout> | undefined;
for (const path of WATCHED) {
  watch(`${ROOT}/${path}`, { recursive: true }, () => {
    clearTimeout(timer);
    timer = setTimeout(regenerate, 100);
  });
}

await regenerate();
console.log(`Watching ${WATCHED.join(", ")}`);
