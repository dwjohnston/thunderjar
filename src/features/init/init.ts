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

// `thunderjar init`: writes a starter `.thunderjar/` folder into a project.
import { FOLDER } from "../../domain/config/projectLayout.ts";
import type { Services } from "../../services/Services.ts";
import { type Repository, scaffold } from "./scaffold.ts";

export type InitResult = {
  /** Whether `init` created `.thunderjar/` itself. */
  createdFolder: boolean;
  /** Paths in `.thunderjar/` that `init` created. */
  created: string[];
  /** Paths in `.thunderjar/` that already existed, and that `init` left as they were. */
  existing: string[];
};

/**
 * The `origin` remote of the git repository `dir` is in, and the commit it is at, or undefined
 * outside one, before its first commit, or without an `origin`.
 */
async function projectRepository(dir: string, { process }: Pick<Services, "process">): Promise<Repository | undefined> {
  const git = async (args: string[]) => {
    const result = await process.run(["git", ...args], { cwd: dir });
    return result.exitCode === 0 ? result.stdout.trim() : undefined;
  };
  const commit = await git(["rev-parse", "--verify", "--quiet", "HEAD"]);
  const url = commit && (await git(["remote", "get-url", "origin"]));
  return commit && url ? { url, commit } : undefined;
}

/**
 * Scaffolds `<projectDir>/.thunderjar/`. Never overwrites a file, so running it again only adds what's missing.
 * A nested `package.json` is created only when the project has no `package.json` of its own.
 * Its code state clones the project's `origin` at its current commit, when it has one.
 */
export async function scaffoldProject(projectDir: string, deps: Pick<Services, "fs" | "process">): Promise<InitResult> {
  const { fs } = deps;
  const root = `${projectDir}/${FOLDER}`;
  const createdFolder = !(await fs.isDirectory(root));
  const nestedPackage = !(await fs.exists(`${projectDir}/package.json`));

  const repository = await projectRepository(projectDir, deps);

  const result: InitResult = { createdFolder, created: [], existing: [] };
  for (const [path, content] of Object.entries(scaffold({ nestedPackage, repository }))) {
    if (await fs.exists(`${root}/${path}`)) {
      result.existing.push(path);
      continue;
    }
    await fs.write(`${root}/${path}`, content);
    result.created.push(path);
  }
  return result;
}

/**
 * `thunderjar init` in the folder it's run in: scaffolds `.thunderjar/` there, and prints each path
 * it created, then each it left as it was. Returns the exit code.
 */
export async function init(deps: Pick<Services, "fs" | "process" | "env" | "displayer">): Promise<number> {
  const { displayer } = deps;
  const { createdFolder, created, existing } = await scaffoldProject(deps.env.cwd, deps);
  const paint = displayer.paint();
  if (createdFolder) displayer.print(`${paint.green("Created")} ${FOLDER}/`);
  for (const path of created) displayer.print(`${paint.green("Created")} ${FOLDER}/${path}`);
  for (const path of existing) displayer.print(paint.dim(`Exists  ${FOLDER}/${path}`));
  return 0;
}
