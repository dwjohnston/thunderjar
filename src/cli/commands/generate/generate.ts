import type { Services } from "../../services.ts";
import { Command } from "commander";
import { type Problem } from "../../../domain/config/problems.ts";
import { findThunderjarRoot } from "../../../domain/config/projectFiles.ts";
import { FOLDER } from "../../../domain/config/projectLayout.ts";
import { reportingConfigErrors } from "../../configErrors.ts";
import { GENERATED_PATH, writeParameterNames } from "./parameterNames.ts";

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
 * Writes the typed parameter names of the nearest `.thunderjar/` folder, in `cwd` or above it.
 * Returns the path it wrote.
 */
export async function generate(deps: Pick<Services, "fs" | "moduleLoader">, cwd: string): Promise<{ path: string; problems: Problem[] }> {
  const root = await findThunderjarRoot(deps, cwd);
  const problems = await writeParameterNames(deps, root);
  return { path: `${root}/${GENERATED_PATH}`, problems };
}

export function createGenerateCommand(services: Services): Command {
  return new Command("generate")
    .description(
      `Write the names declared under ${FOLDER}/parameters/ to ${FOLDER}/${GENERATED_PATH}, so a test case that names an undeclared parameter is a type error.`,
    )
    .action(
      reportingConfigErrors(services, async () => {
        const { path, problems } = await generate(services, services.env.cwd);
        for (const { file, field, message } of problems) {
          services.displayer.printWarning(`${FOLDER}/${file}: ${field ? `${field}: ` : ""}${message} Its pairs take any model.`);
        }
        const paint = services.displayer.paint();
        services.displayer.print(`${paint.green("Wrote")} ${paint.cyan(relativeTo(services.env.cwd, path))}`);
      }),
    );
}
