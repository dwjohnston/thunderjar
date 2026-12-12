#!/usr/bin/env bun
// AI-generated script. Review before relying on it.
// Builds `thunderjar view`'s page as a static site that reads Supabase, for the docs site's /viewer/.
// It isn't versioned with the docs: the data is live, so every docs version links to the same viewer.
import { build, write } from "bun";
import type { ViewConfig } from "../src/cli/commands/view/app/dataSource.ts";

const OUT_DIR = Bun.argv[2] ?? ".viewer-dist";
const ENTRY = "src/cli/commands/view/app/index.html";

const url = Bun.env.SUPABASE_URL;
const anonKey = Bun.env.SUPABASE_ANON_KEY;
const schema = Bun.env.SUPABASE_VIEWER_SCHEMA;
// The Thunderjar project whose runs it shows, as its config's `project`.
const project = Bun.env.SUPABASE_VIEWER_PROJECT;
if (!url || !anonKey || !schema || !project) {
  console.error("Needs SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_VIEWER_SCHEMA (e.g. thunderjar_viewer) and SUPABASE_VIEWER_PROJECT (e.g. thunderjar).");
  process.exit(1);
}

const result = await build({ entrypoints: [ENTRY], outdir: OUT_DIR, minify: true, publicPath: "./" });
if (!result.success) {
  for (const message of result.logs) console.error(message);
  process.exit(1);
}

await write(`${OUT_DIR}/view-config.json`, JSON.stringify({ source: "supabase", url, anonKey, schema, project } satisfies ViewConfig));
console.log(`Viewer built to ${OUT_DIR}`);
