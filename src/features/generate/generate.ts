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

// `thunderjar generate`: writes the names a project declares as global types, so a test case that
// names an undeclared parameter is a type error.
import { findThunderjarRoot } from "../../domain/config/projectFiles.ts";
import { FOLDER, PARAMETERS } from "../../domain/config/projectLayout.ts";
import type { Services } from "../../services/Services.ts";
import { GENERATED_PATH, writeParameterNames } from "./parameterNames.ts";

/** Where `generate` writes, for the command's description: `.thunderjar/_generated/parameterNames.d.ts`. */
export const GENERATED_FILE = `${FOLDER}/${GENERATED_PATH}`;
/** Where it reads the names from. */
export const PARAMETERS_FOLDER = `${FOLDER}/${PARAMETERS}`;

/** `path`, an absolute path under `dir` or a folder above it, relative to `dir`. */
function relativeTo(dir: string, path: string): string {
  let up = "";
  let base = dir.replace(/\/+$/, "");
  while (!path.startsWith(`${base}/`)) {
    up += "../";
    base = base.slice(0, base.lastIndexOf("/"));
  }
  return up + path.slice(base.length + 1);
}

/**
 * Writes the typed parameter names of the nearest `.thunderjar/` folder, in the folder it's run in
 * or above it, and prints the path it wrote, relative to that folder. A harness that fails to load
 * is warned about, and its pairs take any model. Returns the exit code. Throws a ConfigError with
 * no `.thunderjar/` folder.
 */
export async function generate(deps: Pick<Services, "fs" | "moduleLoader" | "env" | "displayer">): Promise<number> {
  const { displayer } = deps;
  const { cwd } = deps.env;
  const root = await findThunderjarRoot(deps, cwd);
  const problems = await writeParameterNames(deps, root);
  for (const { file, field, message } of problems) {
    displayer.printWarning(`${FOLDER}/${file}: ${field ? `${field}: ` : ""}${message} Its pairs take any model.`);
  }
  const paint = displayer.paint();
  displayer.print(`${paint.green("Wrote")} ${paint.cyan(relativeTo(cwd, `${root}/${GENERATED_PATH}`))}`);
  return 0;
}
