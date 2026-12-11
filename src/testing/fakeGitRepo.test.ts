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

import { describe, expect, test } from "bun:test";
import { FakeProcess } from "../services/Process/FakeProcess.ts";
import { EMPTY_TREE, FakeGitRepo } from "./fakeGitRepo.ts";

function repository() {
  const repo = new FakeGitRepo("/notes");
  const process = new FakeProcess().on(repo.matches, repo.script);
  const git = async (args: string[], options: { stdin?: string; env?: Record<string, string>; cwd?: string } = {}) => {
    const result = await process.run(["git", ...args], { cwd: "/notes", ...options });
    return { exitCode: result.exitCode, stdout: result.stdout.trim() };
  };
  return { repo, git };
}

describe(FakeGitRepo, () => {
  test("a commit moves the branch, and its files are read back", async () => {
    const { repo, git } = repository();
    const first = repo.commit("Add the shopping list", { "shopping.txt": "milk\n" });
    const second = repo.commit("Add eggs", { "shopping.txt": "milk\neggs\n" });

    expect((await git(["rev-parse", "HEAD"])).stdout).toBe(second);
    expect((await git(["rev-parse", "HEAD^"])).stdout).toBe(first);
    expect(repo.filesAt(first)).toEqual({ "shopping.txt": "milk\n" });
    expect((await git(["log", "--reverse", "--format=%H %s", `${first}..HEAD`])).stdout).toBe(`${second} Add eggs`);
    expect((await git(["merge-base", "--is-ancestor", first, second])).exitCode).toBe(0);
    expect((await git(["merge-base", "--is-ancestor", second, first])).exitCode).toBe(1);
  });

  test("a folder outside the repository isn't one, and a repository with no commits has no HEAD", async () => {
    const { git } = repository();
    expect((await git(["rev-parse", "--show-toplevel"], { cwd: "/elsewhere" })).exitCode).toBe(128);
    expect((await git(["rev-parse", "--show-toplevel"], { cwd: "/notes/drafts" })).stdout).toBe("/notes");
    expect((await git(["rev-parse", "--verify", "--quiet", "HEAD"])).exitCode).not.toBe(0);
  });

  test("the working tree is staged into the index a command names, and written as a tree", async () => {
    const { repo, git } = repository();
    expect((await git(["write-tree"], { env: { GIT_INDEX_FILE: "/tmp/index" } })).stdout).toBe(EMPTY_TREE);
    repo.files = { "todo.txt": "buy milk\n" };
    await git(["add", "-A"], { env: { GIT_INDEX_FILE: "/tmp/index" } });
    const tree = (await git(["write-tree"], { env: { GIT_INDEX_FILE: "/tmp/index" } })).stdout;

    expect(repo.filesAt(tree)).toEqual({ "todo.txt": "buy milk\n" });
    expect((await git(["ls-tree", "-r", "--name-only", tree])).stdout).toBe("todo.txt");
    expect(repo.indexTouched).toBe(false);
  });

  test("update-ref refuses a ref that isn't where the old value says", async () => {
    const { repo, git } = repository();
    const commit = repo.commit("Start");
    expect((await git(["update-ref", "refs/lists/today", commit, ""])).exitCode).toBe(0);
    expect((await git(["update-ref", "refs/lists/today", commit, ""])).exitCode).toBe(128);
    expect((await git(["for-each-ref", "--format=%(refname) %(objectname)", "refs/lists/"])).stdout).toBe(`refs/lists/today ${commit}`);

    await git(["update-ref", "--stdin"], { stdin: "delete refs/lists/today\n" });
    expect(repo.refNames("refs/lists/")).toEqual([]);
  });

  test("a tag holds its text, and peels to its commit's tree", async () => {
    const { repo, git } = repository();
    const commit = repo.commit("Start", { "a.txt": "a" });
    const tag = (await git(["mktag"], { stdin: `object ${commit}\ntype commit\ntag today\n\nthe note\n` })).stdout;

    expect(repo.typeOf(tag)).toBe("tag");
    expect((await git(["cat-file", "tag", tag])).stdout).toEndWith("the note");
    expect((await git(["rev-parse", `${tag}^{tree}`])).stdout).toBe(repo.commitAt(commit).tree);
  });

  test("remote commands are recorded, and an unknown command throws", async () => {
    const { repo, git } = repository();
    await git(["push", "origin", "main"]);
    expect(repo.remoteCalls).toEqual([["push", "origin", "main"]]);
    await expect(git(["bisect", "start"])).rejects.toThrow("doesn't know `git bisect start`");
  });
});
