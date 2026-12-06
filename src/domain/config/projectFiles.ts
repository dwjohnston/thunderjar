// Finds a project's `.thunderjar/` folder, and lists what is in its folders.
import type { Services } from "../../services/Services.ts";
import { ConfigError } from "./problems.ts";
import { FOLDER } from "./projectLayout.ts";

type Deps = Pick<Services, "fs">;

/** Whether `<root>/<path>` exists: a folder if `path` ends in `/`, a file otherwise. */
export async function existsIn({ fs }: Deps, root: string, path: string): Promise<boolean> {
  return path.endsWith("/") ? fs.isDirectory(`${root}/${path}`) : fs.exists(`${root}/${path}`);
}

const parentOf = (dir: string) => dir.slice(0, dir.lastIndexOf("/")) || "/";

/** The nearest `.thunderjar/` folder, in `startDir`, an absolute path, or the folders above it. */
export async function findThunderjarRoot({ fs }: Deps, startDir: string): Promise<string> {
  let dir = startDir.replace(/(.)\/+$/, "$1");
  for (;;) {
    const candidate = dir === "/" ? `/${FOLDER}` : `${dir}/${FOLDER}`;
    if (await fs.isDirectory(candidate)) return candidate;
    if (dir === "/") break;
    dir = parentOf(dir);
  }
  throw new ConfigError(`No ${FOLDER}/ folder in ${startDir} or any folder above it. Run \`thunderjar init\` first.`);
}

/** The folders directly in `<root>/<dir>`, sorted. None if it doesn't exist. */
export async function foldersIn(deps: Deps, root: string, dir: string): Promise<string[]> {
  const folders: string[] = [];
  for (const name of await deps.fs.glob("*", { cwd: `${root}/${dir}`, onlyFiles: false })) {
    if (await existsIn(deps, root, `${dir}/${name}/`)) folders.push(name);
  }
  return folders;
}

/** The names of the `.ts` files directly in `<root>/<dir>`, without `.ts`, sorted. None if it doesn't exist. */
export async function tsFilesIn({ fs }: Deps, root: string, dir: string): Promise<string[]> {
  return (await fs.glob("*.ts", { cwd: `${root}/${dir}` })).map((path) => path.slice(0, -".ts".length));
}
