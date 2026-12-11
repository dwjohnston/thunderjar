/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

// The image store's deleteCommand: deletes one image from ghcr, which refuses deletes through the
// registry API. `purge image` runs it from the repository root, as
//
//   bun .thunderjar/ghcr-delete-image.ts ghcr.io/<owner>/<package>:<tag>
//
// It deletes the package version that carries the tag, with `gh api`. Needs the owner's token, with
// the delete:packages scope (`gh auth refresh -s delete:packages`). A tag no version carries is already
// gone, which counts as deleted.

import { $ } from "bun";

const reference = Bun.argv[2];
const match = reference?.match(/^ghcr\.io\/([^/]+)\/(.+):([^:/]+)$/);
if (!match) {
  process.stderr.write(`expected ghcr.io/<owner>/<package>:<tag>, got ${reference}\n`);
  process.exit(2);
}
const [, owner, name, tag] = match as unknown as [string, string, string, string];

// Where to read the package's versions, and where to delete them. GitHub lets only the owner delete
// a user's package version, through /user, so the token must be the owner's; an organisation's
// admins can delete through /orgs.
const packagePaths = async (): Promise<{ read: string; remove: string }> => {
  const user = `/users/${owner}/packages/container/${encodeURIComponent(name)}`;
  if ((await $`gh api ${user} --silent`.quiet().nothrow()).exitCode === 0) {
    const login = (await $`gh api /user -q .login`.text()).trim();
    if (login !== owner) throw new Error(`${owner}/${name} belongs to ${owner}, so only ${owner}'s token can delete from it, not ${login}'s`);
    return { read: user, remove: `/user/packages/container/${encodeURIComponent(name)}` };
  }
  const org = `/orgs/${owner}/packages/container/${encodeURIComponent(name)}`;
  if ((await $`gh api ${org} --silent`.quiet().nothrow()).exitCode === 0) return { read: org, remove: org };
  throw new Error(`no container package ${owner}/${name} on GitHub`);
};

// `purge image` reports the last line of stderr, so a failure prints only its message.
const fail = (message: string): never => {
  process.stderr.write(`${message}\n`);
  process.exit(1);
};
const { read: path, remove } = await packagePaths().catch((error: Error) => fail(error.message));
// Versions come newest first, and the package has thousands, so stop at the first page with the tag.
let id = "";
for (let page = 1; id === ""; page++) {
  const versions = (await $`gh api ${`${path}/versions?per_page=100&page=${page}`}`.json()) as { id: number; metadata: { container: { tags: string[] } } }[];
  if (versions.length === 0) process.exit(0);
  id = String(versions.find((version) => version.metadata.container.tags.includes(tag))?.id ?? "");
}

const deleted = await $`gh api -X DELETE ${`${remove}/versions/${id}`}`.quiet().nothrow();
if (deleted.exitCode !== 0) {
  process.stderr.write(`gh api couldn't delete ${reference} (version ${id}): ${deleted.stderr.toString().trim()}\n`);
  process.exit(1);
}
