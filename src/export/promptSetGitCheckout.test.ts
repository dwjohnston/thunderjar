// 🤖 This file was created with AI. Humans: add your notes here.
import { $ } from "bun";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { declaredBy } from "../domain/declarations.ts";
import { PROMPT_FILE_PATTERN, promptSetGitCheckout, promptSetGitCheckoutScript } from "./promptSetGitCheckout.ts";

const repo = "https://github.com/dwjohnston/thunderjar.git";
const SHA = "530f47780718b56122d2fce6a8d87011632cf546";

test("is a prompt set declaration", () => {
  expect(declaredBy(promptSetGitCheckout({ repo, commit: SHA }))).toBe("declarePromptSet");
});

test("resolves a tag to its peeled commit", async () => {
  const state = promptSetGitCheckout({ repo, tag: "v1" });
  const resolved = await state.resolve!(state.config!, { exec: async () => `aaaa\trefs/tags/v1\n${SHA}\trefs/tags/v1^{}` });
  expect(resolved).toBe(SHA);
  expect(state.applyParameter!(state.config!, { dir: "d", resolved })).toStartWith(`RUN cd /workspace \\\n  && git fetch --quiet ${repo} ${SHA}`);
});

test("config takes one of commit, branch or tag", () => {
  promptSetGitCheckout({ repo, commit: SHA });
  promptSetGitCheckout({ repo, branch: "main" });
  promptSetGitCheckout({ repo, tag: "v1" });
  // @ts-expect-error - none of them
  promptSetGitCheckout({ repo });
  // @ts-expect-error - two of them
  promptSetGitCheckout({ repo, branch: "main", tag: "v1" });
});

describe("PROMPT_FILE_PATTERN", () => {
  const matches = (path: string) => new RegExp(PROMPT_FILE_PATTERN).test(path);

  test.each([
    "AGENTS.md",
    "CLAUDE.md",
    "packages/cli/AGENTS.md",
    ".claude/skills/x/SKILL.md",
    ".claude/settings.json",
    ".agents/skills/x/SKILL.md",
    ".opencode/agent/review.md",
    "packages/cli/.claude/skills/x/SKILL.md",
    ".github/copilot-instructions.md",
    ".github/instructions/ts.instructions.md",
    ".github/prompts/review.prompt.md",
    ".github/agents/review.agent.md",
    ".github/skills/x/SKILL.md",
  ])("includes %s", (path) => expect(matches(path)).toBe(true));

  test.each(["README.md", "NOT_AGENTS.md", "AGENTS.md.bak", "src/claude.ts", ".github/workflows/ci.yml", "docs/.github/copilot-instructions.md"])(
    "leaves out %s",
    (path) => expect(matches(path)).toBe(false),
  );
});

describe("the script, run against real repositories", () => {
  const root = `${Bun.env.TMPDIR ?? "/tmp"}/promptSetGitCheckout-${crypto.randomUUID()}`;
  const source = `${root}/source`;
  const workspace = `${root}/workspace`;
  afterAll(async () => {
    await $`rm -rf ${root}`;
  });

  const git = (dir: string) => ({
    commitAll: async (message: string) => {
      await $`git -C ${dir} add -A && git -C ${dir} -c user.name=t -c user.email=t@t commit --quiet -m ${message}`;
      return (await $`git -C ${dir} rev-parse HEAD`.text()).trim();
    },
  });
  const write = (path: string, text: string) => Bun.write(path, text);

  beforeAll(async () => {
    // The prompt files' source: a different AGENTS.md, a new skill, and no CLAUDE.md.
    await $`git init --quiet ${source}`;
    await write(`${source}/AGENTS.md`, "new agents");
    await write(`${source}/.agents/skills/tidy/SKILL.md`, "tidy skill");
    await write(`${source}/.github/workflows/ci.yml`, "source ci");
    await write(`${source}/src/app.ts`, "source app");
    const commit = await git(source).commitAll("source");

    // The code state: its own prompt files, and code that must be left alone.
    await $`git init --quiet ${workspace}`;
    await write(`${workspace}/AGENTS.md`, "old agents");
    await write(`${workspace}/CLAUDE.md`, "@AGENTS.md");
    await write(`${workspace}/.claude/skills/old/SKILL.md`, "old skill");
    await write(`${workspace}/.github/workflows/ci.yml`, "workspace ci");
    await write(`${workspace}/src/app.ts`, "workspace app");
    await git(workspace).commitAll("code state");

    await $`sh -c ${promptSetGitCheckoutScript(source, commit, workspace)}`.env({ ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
  });

  test("the prompt files are the source's", async () => {
    expect(await Bun.file(`${workspace}/AGENTS.md`).text()).toBe("new agents");
    expect(await Bun.file(`${workspace}/.agents/skills/tidy/SKILL.md`).text()).toBe("tidy skill");
  });

  test("prompt files the source doesn't have are removed", async () => {
    expect(await Bun.file(`${workspace}/CLAUDE.md`).exists()).toBe(false);
    expect(await Bun.file(`${workspace}/.claude/skills/old/SKILL.md`).exists()).toBe(false);
  });

  test("everything else is the code state's", async () => {
    expect(await Bun.file(`${workspace}/src/app.ts`).text()).toBe("workspace app");
    expect(await Bun.file(`${workspace}/.github/workflows/ci.yml`).text()).toBe("workspace ci");
  });

  test("the change is one commit, and the tree is clean", async () => {
    expect((await $`git -C ${workspace} log --format=%s -1`.text()).trim()).toBe("Thunderjar: apply promptSet");
    expect(await $`git -C ${workspace} status --porcelain`.text()).toBe("");
  });
});
