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

// `checkout` against real Docker and real git: a postrun image is built here, with a commit and a
// file left uncommitted in its workspace, and a container run recorded of it is checked out to a
// branch of a git repository in a temporary folder. Skipped by `bun test`; run with
// `bun run test:docker`. The image is named under a throwaway prefix, and removed afterwards.
import { $ } from "bun";
import { afterAll, describe, expect, test } from "bun:test";
import { declareConfig, sqliteStore } from "../../export/declarations.ts";
import { createClockService } from "../../services/Clock/Clock.ts";
import { FakeDisplayer } from "../../services/Displayer/FakeDisplayer.ts";
import { createDockerService } from "../../services/Docker/Docker.ts";
import { createEnvService } from "../../services/Env/Env.ts";
import { createFsService } from "../../services/Fs/Fs.ts";
import { createHttpService } from "../../services/Http/Http.ts";
import { FakeModuleLoader } from "../../services/ModuleLoader/FakeModuleLoader.ts";
import { createProcessService } from "../../services/Process/Process.ts";
import { createRandomService } from "../../services/Random/Random.ts";
import { FakeRunDataStore } from "../../services/RunDataStore/FakeRunDataStore.ts";
import type { ContainerRunRecord } from "../../services/RunDataStore/RunDataStore.ts";
import { pullImage } from "../../testing/pullImage.ts";
import { checkout } from "./checkout.ts";

const IMAGE = `tj-test-${crypto.randomUUID().slice(0, 8)}-postrun:checkout`;
const EXECUTION = "01M3YGZ4G89AQH8YEY8EM0TWPQ";
const GIT = "git -c user.name=test -c user.email=test@example.com -c commit.gpgsign=false";
const DOCKERFILE = [
  "FROM alpine/git",
  "WORKDIR /workspace",
  `RUN git init --quiet && echo 'export const isPrime = () => true;' > isPrime.ts && git add --all && ${GIT} commit --quiet -m 'Add isPrime'`,
  "RUN echo 'not committed' > notes.txt",
].join("\n");

const lines = (text: string) => text.split("\n").filter(Boolean);

describe.skipIf(!Bun.env.THUNDERJAR_DOCKER_TESTS)("checkout, against real Docker", () => {
  let dir: string | undefined;
  afterAll(async () => {
    await $`docker image rm --force ${IMAGE}`.quiet().nothrow();
    if (dir !== undefined) await $`rm -rf ${dir}`.quiet();
  });

  test("a run checked out is a branch whose tree is its postrun workspace: the agent's commit, and a commit of what it left uncommitted", async () => {
    await pullImage("alpine/git");
    await $`docker build --quiet --tag ${IMAGE} - < ${new Response(DOCKERFILE)}`.quiet();
    dir = (await $`mktemp -d`.text()).trim();
    await Bun.write(`${dir}/.thunderjar/thunderjar.config.ts`, "// Held by the FakeModuleLoader.\n");
    // The project's folder is left untracked, so it's still there on the run's branch.
    await $`git init --quiet && ${{ raw: GIT }} commit --quiet --allow-empty -m project`.cwd(dir).quiet();
    const record = {
      executionId: EXECUTION,
      testCase: "two-harnesses",
      permutation: 1,
      permutationHash: "4f9a21c8".padEnd(64, "0"),
      iteration: 1,
      postrunImage: IMAGE,
      ranAt: "2026-10-02T00:00:00.000Z",
      execution: { startedAt: 1, finishedAt: 2, exitCode: 0 },
      result: {},
    } as ContainerRunRecord;
    const env = { ...createEnvService(), cwd: dir };
    const [clock, fs, process] = [createClockService(), createFsService(), createProcessService()];
    const displayer = new FakeDisplayer();
    const deps = {
      fs,
      moduleLoader: new FakeModuleLoader({
        [`${dir}/.thunderjar/thunderjar.config.ts`]: { default: declareConfig({ imageStore: null, runDataStore: sqliteStore({ path: "./.thunderjar/.data/runs.sqlite" }) }) },
      }),
      env,
      runDataStore: new FakeRunDataStore({ containerRuns: [record] }),
      runtimeDocker: createDockerService({ command: ["docker"], pull: "never" }, { env, clock, http: createHttpService(), fs, process }),
      process,
      random: createRandomService(clock),
      displayer,
    };
    const branch = `thunderjar/run/two-harnesses/${EXECUTION}/h4f9a21c8-i00`;

    const exitCode = await checkout(`${EXECUTION}-h4f9a21c8-i00`, {}, deps);

    expect({ printed: displayer.printed, errors: displayer.errors, exitCode }).toEqual({ printed: [`Checked out ${branch}`], errors: [], exitCode: 0 });
    expect((await $`git branch --show-current`.cwd(dir).text()).trim()).toBe(branch);
    // The branch's files are the workspace's, as the agent left them.
    expect(lines(await $`git ls-tree -r --name-only HEAD`.cwd(dir).text()).toSorted()).toEqual(["isPrime.ts", "notes.txt"]);
    expect(await $`git show HEAD:notes.txt`.cwd(dir).text()).toBe("not committed\n");
    expect(lines(await $`git log --format=%s`.cwd(dir).text())).toEqual(["Thunderjar: what the agent left uncommitted", "Add isPrime"]);
    // The bundle's file is gone from the git folder.
    expect(lines(await $`ls .git`.cwd(dir).text()).filter((name) => name.endsWith(".bundle"))).toEqual([]);

    // Checked out again, it's the same commit, so the branch is switched to.
    expect(await checkout(`${EXECUTION}-h4f9a21c8-i00`, {}, deps)).toBe(0);
  });
});
