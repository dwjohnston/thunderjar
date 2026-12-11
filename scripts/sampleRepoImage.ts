/*
 * 🤖 This file was created with AI
 *
 * Harness: Claude Code
 * Model: claude-opus-5-5
 * Session Id: session_01LCLeLmJ8bpSKrwzpqUF38d
 *
 * Humans: add your notes here
 */

// The sample repo image: a codebase that has never had Thunderjar, and each harness's CLI, from
// scenario 0601's Dockerfile, to try `thunderjar capture` in as a user would. Its tag is a hash of
// what it's built from, so a stale image can be told from a current one: a changed Dockerfile,
// project file or harness version means a new tag. Thunderjar isn't in the image, so changes to
// src/ never make it stale.
//
// Build it with `bun run di:build:sample-repo`.
import { $, CryptoHasher, Glob } from "bun";
import pkg from "../package.json" with { type: "json" };
import { abbreviateHash } from "../src/domain/config/permutations.ts";
import { STARTER_FOLDERS } from "../src/domain/starterHarnesses.ts";

const REPO_ROOT = Bun.fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "");
/** Scenario 0601: the image's Dockerfile, and the project it copies in. */
export const SAMPLE_REPO_FOLDER = `${REPO_ROOT}/fixtures/06_capture/0601_sample_repo`;
export const SAMPLE_REPO_REPOSITORY = "thunderjar-sample-repo";
/** The label that holds the image's full hash. */
export const HASH_LABEL = "thunderjar.sample-repo.hash";

/** The version in a starter harness's folder name, e.g. `2.1.311` from `claude-code-2.1.311`. */
const versionOf = (folder: string) => folder.slice(folder.lastIndexOf("-") + 1);

/** The Dockerfile's build args: Bun as the package pins it, and each harness at its starter version. */
export const BUILD_ARGS: Record<string, string> = {
  BUN_VERSION: pkg.dependencies.bun,
  CLAUDE_CODE_VERSION: versionOf(STARTER_FOLDERS.claudeCode),
  COPILOT_VERSION: versionOf(STARTER_FOLDERS.copilot),
  OPENCODE_VERSION: versionOf(STARTER_FOLDERS.opencode),
};

/**
 * The image's build context, the scenario folder, and a sha256 of each file's path and contents and
 * of the build args. The same inputs always give the same hash.
 */
export async function sampleRepoContext(folder = SAMPLE_REPO_FOLDER, buildArgs = BUILD_ARGS) {
  const files = (await Array.fromAsync(new Glob("**").scan({ cwd: folder, dot: true }))).toSorted();
  const hasher = new CryptoHasher("sha256");
  for (const path of files) {
    hasher.update(`${path}\0`);
    hasher.update(await Bun.file(`${folder}/${path}`).arrayBuffer());
    hasher.update("\0");
  }
  for (const [name, value] of Object.entries(buildArgs).toSorted(([a], [b]) => a.localeCompare(b))) hasher.update(`${name}=${value}\0`);
  return { folder, files, buildArgs, hash: hasher.digest("hex") };
}

/** The tag of the image for the current inputs, e.g. `thunderjar-sample-repo:h1a2b3c4d`. */
export const sampleRepoTag = (hash: string) => `${SAMPLE_REPO_REPOSITORY}:h${abbreviateHash(hash)}`;

export async function imageExists(tag: string): Promise<boolean> {
  return (await $`docker image inspect ${tag}`.quiet().nothrow()).exitCode === 0;
}

/**
 * Builds and packs Thunderjar into `dir`, as `npm publish` would, and returns the tarball's path.
 * The package smoke test installs it the same way.
 */
export async function packThunderjar(dir: string): Promise<string> {
  const run = async (step: string, command: ReturnType<typeof $>) => {
    const result = await command.cwd(REPO_ROOT).quiet().nothrow();
    if (result.exitCode !== 0) throw new Error(`${step} failed:\n${result.stdout.toString()}${result.stderr.toString()}`);
    return result.stdout.toString();
  };
  await run("bun run build", $`bun run build`);
  // npm pack prints the tarball's name last on stdout, and its notices on stderr.
  const out = await run("npm pack", $`npm pack --pack-destination ${dir}`);
  return `${dir}/${out.trim().split("\n").at(-1)}`;
}
