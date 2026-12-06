/*
 * 🤖 This file was created with AI
 *
 * Harness: Claude Code
 * Model: claude-opus-5-5
 * Session Id: 2c687305-6347-4bf9-986d-08bb47278936
 *
 * Humans: add your notes here
 */

// What capture writes with git: snapshots of the working tree, and the records kept in tag messages.
// Each step is one short git call, through the Process service.
import { git, gitSucceeds, parseRecord } from "../../domain/capture/git.ts";
import { refName } from "../../domain/capture/names.ts";
import type { Services } from "../../services/Services.ts";

type Git = Pick<Services, "process">;

/**
 * Snapshot commits and tag objects are written by this identity, so capture works where `user.name` isn't
 * set, and a record never claims to be the user's own commit.
 */
export const IDENTITY = {
  GIT_AUTHOR_NAME: "Thunderjar capture",
  GIT_AUTHOR_EMAIL: "capture@thunderjar.invalid",
  GIT_COMMITTER_NAME: "Thunderjar capture",
  GIT_COMMITTER_EMAIL: "capture@thunderjar.invalid",
};

export function refExists(root: string, ref: string, deps: Git): Promise<boolean> {
  return gitSucceeds(deps, root, ["show-ref", "--verify", "--quiet", ref]);
}

/** Where capture keeps its own files: inside the shared git directory, so they're never committed. */
export async function captureDir(root: string, deps: Git): Promise<string> {
  return `${await git(deps, root, ["rev-parse", "--path-format=absolute", "--git-common-dir"])}/thunderjar`;
}

const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

/**
 * Stages everything in the working tree, tracked or not, and writes it as a tree. Leaves the branch, the
 * index and the working tree as they are.
 *
 * It stages into a copy of the index: git reuses the copy's cached file details, so `add -A` stays fast on a
 * large repository.
 */
export async function snapshotTree(root: string, deps: Pick<Services, "process" | "fs" | "random">): Promise<string> {
  const dir = await captureDir(root, deps);
  const index = `${dir}/index-${deps.random.uuid()}`;
  const realIndex = await git(deps, root, ["rev-parse", "--path-format=absolute", "--git-path", "index"]);
  try {
    await deps.fs.mkdir(dir);
    if (await deps.fs.exists(realIndex)) await deps.fs.write(index, await deps.fs.readBytes(realIndex));
    const env = { ...IDENTITY, GIT_INDEX_FILE: index };
    await git(deps, root, ["add", "-A"], { env });
    return await git(deps, root, ["write-tree"], { env });
  } finally {
    await deps.fs.remove(index).catch(() => {});
  }
}

/** The tree of `commit`, or the empty tree for none. */
export async function treeOf(root: string, commit: string | null, deps: Git): Promise<string> {
  return commit ? git(deps, root, ["rev-parse", `${commit}^{tree}`]) : EMPTY_TREE;
}

/** Writes a commit of `tree` by capture's identity, with `parents` and `message`. `env` can fix its dates. */
export function commitTree(root: string, tree: string, parents: (string | null)[], message: string, env: Record<string, string>, deps: Git): Promise<string> {
  const parentArgs = parents.filter((parent): parent is string => !!parent).flatMap((parent) => ["-p", parent]);
  return git(deps, root, ["commit-tree", tree, ...parentArgs], { env: { ...IDENTITY, ...env }, stdin: message });
}

/**
 * Points `ref` at a new annotated tag object for `commit`, whose message is `record` as JSON.
 * Refuses to overwrite a ref that already exists.
 */
export async function writeRecord(root: string, ref: string, commit: string, record: unknown, deps: Git): Promise<string> {
  const tagger = await git(deps, root, ["var", "GIT_COMMITTER_IDENT"], { env: IDENTITY });
  const tag = [`object ${commit}`, "type commit", `tag ${ref.slice("refs/".length)}`, `tagger ${tagger}`, "", JSON.stringify(record, null, 2), ""].join("\n");
  const object = await git(deps, root, ["mktag"], { stdin: tag });
  // An empty old value makes update-ref fail when the ref already exists.
  await git(deps, root, ["update-ref", "-m", "thunderjar capture", ref, object, ""]);
  return object;
}

/** Reads the JSON record back out of a ref written by `writeRecord`. */
export async function readRecord<T = Record<string, unknown>>(root: string, ref: string, deps: Git): Promise<T> {
  return parseRecord<T>(await git(deps, root, ["cat-file", "tag", ref]));
}

/** The number of the session's next turn: one more than the highest `turn-<n>` ref. */
export async function nextTurn(root: string, sessionId: string, deps: Git): Promise<number> {
  const prefix = `${refName(sessionId, "start").slice(0, -"start".length)}turn-`;
  const refs = (await git(deps, root, ["for-each-ref", "--format=%(refname)", `${prefix}*`])).split("\n").filter(Boolean);
  return Math.max(0, ...refs.map((ref) => Number(ref.slice(prefix.length))).filter(Number.isInteger)) + 1;
}

