// Building a test case's missing prerun images. `run` builds them
// as it runs, through here.
//
// Each image is built from a build context assembled in a fresh temporary folder, outside the
// project, and removed afterwards, whether or not the build succeeds:
//
//   Dockerfile
//   parameters/<role>/     each folder parameter's files/ folder, at its ctx.dir: see PARAMETER_DIRS.
//                          Its index.ts, and anything else beside files/, is never copied.
import type { BuildOptions } from "../../../domain/declarations.ts";
import { FILES, PARAMETERS } from "../../../domain/config/projectLayout.ts";
import { type HashedPermutation, parsePair } from "../../../domain/config/permutations.ts";
import { type FolderRole, PARAMETER_DIRS } from "../../../domain/prerunDockerfile.ts";
import type { Services } from "../../../services/Services.ts";

/** What building a prerun image takes: the runtime's Docker, and what assembles its build context. */
export type PrerunBuildDeps = Pick<Services, "runtimeDocker" | "fs" | "process" | "env" | "random">;

/** Where each folder parameter of `permutation` is, relative to `.thunderjar/`. */
const parameterFolders = (permutation: HashedPermutation): Record<FolderRole, string> => ({
  baseImage: `${PARAMETERS}/baseImages/${permutation.baseImage}`,
  codeState: `${PARAMETERS}/codeStates/${permutation.codeState}`,
  promptSet: `${PARAMETERS}/promptSets/${permutation.promptSet}`,
  harness: `${PARAMETERS}/harnessModels/${parsePair(permutation.harnessModel).harness}`,
});

/** A fresh, empty folder under the system's temporary folder. */
async function temporaryFolder({ fs, env, random }: PrerunBuildDeps): Promise<string> {
  const dir = `${env.variables.TMPDIR || "/tmp"}/thunderjar-build-${random.uuid()}`;
  await fs.mkdir(dir);
  return dir;
}

/**
 * Copies the `files/` folder of each folder parameter of `permutation`, under `root`, into
 * `contextDir`, following symlinks, with `cp`, which keeps each file's mode. A parameter without
 * one copies nothing.
 */
async function copyParameters({ fs, process }: PrerunBuildDeps, root: string, permutation: HashedPermutation, contextDir: string): Promise<void> {
  const folders = parameterFolders(permutation);
  for (const role of Object.keys(PARAMETER_DIRS) as FolderRole[]) {
    const files = `${root}/${folders[role]}/${FILES}`;
    if (!(await fs.isDirectory(files))) continue;
    const dest = `${contextDir}/${PARAMETER_DIRS[role]}`;
    await fs.mkdir(dest);
    await process.runOrThrow(["cp", "-RL", `${files}/.`, dest]);
  }
}

export type PrerunBuildHooks = {
  /** Called as each image's build starts. */
  onBuilding?: (image: string) => void;
  /** Called as each image's build succeeds. */
  onBuilt?: (image: string) => void;
};

/** A prerun image a test case needs: the first permutation with its image hash, and the image. */
export type PrerunImage = { permutation: HashedPermutation; image: string };

/**
 * Builds `image` from `permutation`'s Dockerfile, of a test case under `root` (the `.thunderjar/`
 * folder), on the runtime's daemon, given `build`'s secrets and SSH agent, calling `hooks`. Its
 * build context is removed after, whether or not the build succeeds. Throws a DockerBuildError if
 * the build fails.
 */
export async function buildPrerunImage(
  deps: PrerunBuildDeps,
  root: string,
  { permutation, image }: PrerunImage,
  hooks: PrerunBuildHooks = {},
  build: BuildOptions = {},
): Promise<void> {
  hooks.onBuilding?.(image);
  const contextDir = await temporaryFolder(deps);
  try {
    await copyParameters(deps, root, permutation, contextDir);
    await deps.fs.write(`${contextDir}/Dockerfile`, permutation.dockerfile);
    await deps.runtimeDocker.build(contextDir, image, build);
  } finally {
    await deps.process.run(["rm", "-rf", contextDir]);
  }
  hooks.onBuilt?.(image);
}
