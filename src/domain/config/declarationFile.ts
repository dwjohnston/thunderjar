// A declaration file of a project: a module whose default export is what a `declareX` function returned.
import type { Services } from "../../services/Services.ts";
import { declaredBy } from "../declarations.ts";
import type { Problem } from "./problems.ts";
import { existsIn } from "./projectFiles.ts";

/** What reading a project takes: its files, and importing them. */
export type ProjectDeps = Pick<Services, "fs" | "moduleLoader">;

/**
 * What `module`, the exports of `file`, declares: its default export, which must be what
 * `declareFn` returned. Otherwise adds the problem to `problems` and returns undefined.
 */
export function declarationOf(module: Record<string, unknown>, file: string, declareFn: string, problems: Problem[]): unknown {
  if (module.default === undefined) {
    problems.push({ file, message: `has no default export. Export \`${declareFn}(...)\` as the default.` });
    return undefined;
  }
  const by = declaredBy(module.default);
  if (by !== declareFn) {
    problems.push({
      file,
      message: by
        ? `default export is wrapped in ${by}, expected ${declareFn}.`
        : `default export is not wrapped in ${declareFn}(...).`,
    });
    return undefined;
  }
  return module.default;
}

/**
 * The default export of `<root>/<file>`, which must be what `declareFn` returned. Otherwise adds
 * the problem to `problems` and returns undefined.
 */
export async function loadDeclaration(
  deps: ProjectDeps,
  root: string,
  file: string,
  declareFn: string,
  problems: Problem[],
): Promise<unknown> {
  if (!(await existsIn(deps, root, file))) {
    problems.push({ file, message: `is missing. Export \`${declareFn}(...)\` from it as the default.` });
    return undefined;
  }
  let module: Record<string, unknown>;
  try {
    module = await deps.moduleLoader.load(`${root}/${file}`);
  } catch (error) {
    problems.push({ file, message: `could not be loaded: ${error instanceof Error ? error.message : String(error)}` });
    return undefined;
  }
  return declarationOf(module, file, declareFn, problems);
}
