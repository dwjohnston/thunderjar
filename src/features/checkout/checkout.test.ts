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
import { FakeClock } from "../../services/Clock/FakeClock.ts";
import { FakeDisplayer } from "../../services/Displayer/FakeDisplayer.ts";
import { DockerContainerError } from "../../services/Docker/dockerCli.ts";
import { FakeDockerService } from "../../services/Docker/FakeDockerService.ts";
import { FakeEnv } from "../../services/Env/FakeEnv.ts";
import { FakeFs } from "../../services/Fs/FakeFs.ts";
import { FakeProcess, type ProcessCall } from "../../services/Process/FakeProcess.ts";
import { FakeRandom } from "../../services/Random/FakeRandom.ts";
import { FakeRunDataStore } from "../../services/RunDataStore/FakeRunDataStore.ts";
import type { ContainerRunRecord } from "../../services/RunDataStore/RunDataStore.ts";
import { fakeProject, smallProject } from "../../testing/fakeProject.ts";
import { CheckoutError, checkout, checkoutBundle, endStateBundle, gitDir, openShell } from "./checkout.ts";

const RECORD = { postrunImage: "ghcr.io/acme/images:postrun-e1-h1-i00", ranAt: "2026-11-01T02:30:00.000Z" } as ContainerRunRecord;
const BUNDLE = new TextEncoder().encode("a git bundle");
const BRANCH = "thunderjar/run/example/e1/1-1";

describe("a postrun image, through the runtime's Docker", () => {
  test("endStateBundle is what the bundle script wrote, run with the commit dated when the container run ran, pulling the image if it has to", async () => {
    const runtimeDocker = new FakeDockerService(new FakeClock()).answerNext("outputOf", BUNDLE);

    expect(await endStateBundle({ runtimeDocker }, RECORD)).toEqual(BUNDLE);
    expect(runtimeDocker.calls).toEqual(["pullingMissing", `outputOf ${RECORD.postrunImage}`]);
    expect(runtimeDocker.scriptsRun[0]?.setEnv).toEqual({ GIT_AUTHOR_DATE: RECORD.ranAt, GIT_COMMITTER_DATE: RECORD.ranAt });
    expect(runtimeDocker.scriptsRun[0]?.script).toContain("bundle create --quiet - HEAD");
  });

  test("openShell attaches a shell, bash if the image has it, and returns its exit code", async () => {
    const runtimeDocker = new FakeDockerService(new FakeClock()).answerNext("attach", 7);

    expect(await openShell({ runtimeDocker }, RECORD)).toBe(7);
    expect(runtimeDocker.calls).toEqual(["pullingMissing", `attach ${RECORD.postrunImage}`]);
    expect(runtimeDocker.scriptsRun[0]?.script).toBe("command -v bash >/dev/null && exec bash || exec sh");
  });
});

/** The arguments of a `git -C /repo …` call, after the folder. */
const gitArgs = ({ argv }: ProcessCall) => (argv[0] === "git" && argv[1] === "-C" && argv[2] === "/repo" ? argv.slice(3) : []);
const git = (subcommand: string) => (call: ProcessCall) => gitArgs(call)[0] === subcommand;
const revParse = (what: string) => (call: ProcessCall) => gitArgs(call)[0] === "rev-parse" && gitArgs(call).includes(what);

/** A repository at /repo, whose fetch leaves FETCH_HEAD at `abc123`, and whose branch is at `existing`, if given. */
function repository(existing?: string) {
  const process = new FakeProcess()
    .on(revParse("--absolute-git-dir"), { stdout: "/repo/.git\n" })
    .on(revParse("FETCH_HEAD"), { stdout: "abc123\n" })
    .on(revParse(`refs/heads/${BRANCH}`), existing === undefined ? { exitCode: 1 } : { stdout: `${existing}\n` })
    .on(git("fetch"), {})
    .on(git("branch"), {})
    .on(git("switch"), {});
  return { process, fs: new FakeFs(), random: new FakeRandom() };
}

const ran = (process: FakeProcess) => process.calls.map((call) => gitArgs(call).join(" "));

describe("checkoutBundle", () => {
  test("fetches the bundle from a file in the git folder, makes the branch at its HEAD, switches to it, and removes the file", async () => {
    const deps = repository();

    await checkoutBundle(deps, "/repo", BUNDLE, BRANCH);

    const [fetch, ...rest] = ran(deps.process).slice(1);
    expect(fetch).toMatch(/^fetch --quiet --no-tags \/repo\/\.git\/thunderjar-checkout-[0-9a-f-]{36}\.bundle HEAD$/);
    expect(rest).toEqual(["rev-parse FETCH_HEAD", `rev-parse --quiet --verify refs/heads/${BRANCH}`, `branch ${BRANCH} abc123`, `switch --quiet ${BRANCH}`]);
    expect(deps.fs.files()).toEqual({});
  });

  test("a branch already at the bundle's commit is switched to, not made", async () => {
    const deps = repository("abc123");

    await checkoutBundle(deps, "/repo", BUNDLE, BRANCH);

    expect(ran(deps.process).slice(-2)).toEqual([`rev-parse --quiet --verify refs/heads/${BRANCH}`, `switch --quiet ${BRANCH}`]);
  });

  test("a branch at another commit is left, with a CheckoutError, and the bundle's file is removed", async () => {
    const deps = repository("fff999");

    const error = await checkoutBundle(deps, "/repo", BUNDLE, BRANCH).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(CheckoutError);
    expect((error as Error).message).toBe(`branch ${BRANCH} already exists, at another commit`);
    expect(ran(deps.process).some((command) => command.startsWith("switch"))).toBe(false);
    expect(deps.fs.files()).toEqual({});
  });

  test("a git command that fails is a CheckoutError, with the last line git wrote", async () => {
    const process = new FakeProcess().on(revParse("--absolute-git-dir"), { stdout: "/repo/.git\n" }).on(git("fetch"), { exitCode: 128, stderr: "hint: check the file\nfatal: not a bundle\n" });

    const error = await checkoutBundle({ process, fs: new FakeFs(), random: new FakeRandom() }, "/repo", BUNDLE, BRANCH).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(CheckoutError);
    expect((error as Error).message).toBe("fatal: not a bundle");
  });

  test("outside a git repository there's no git folder, and nothing to check out into", async () => {
    const process = new FakeProcess().on(revParse("--absolute-git-dir"), { exitCode: 128, stderr: "fatal: not a git repository" });

    expect(await gitDir({ process }, "/repo")).toBeUndefined();
    expect(checkoutBundle({ process, fs: new FakeFs(), random: new FakeRandom() }, "/repo", BUNDLE, BRANCH)).rejects.toThrow("/repo isn't in a git repository");
  });
});

describe("checkout", () => {
  const EXECUTION = "01M3YGZ4G89AQH8YEY8EM0TWPQ";
  const HASH = "4f9a21c8";
  const RUN_ID = `${EXECUTION}-h${HASH}-i00`;
  const RUN_BRANCH = `thunderjar/run/two-harnesses/${EXECUTION}/h${HASH}-i00`;
  const recorded = (more: Partial<ContainerRunRecord> = {}) =>
    ({
      executionId: EXECUTION,
      testCase: "two-harnesses",
      task: "is-prime",
      permutation: 1,
      permutationHash: HASH.padEnd(64, "0"),
      iteration: 1,
      postrunImage: `thunderjar-postrun:${EXECUTION}-1-1`,
      ranAt: "2026-10-02T00:00:00.000Z",
      execution: { startedAt: 1, finishedAt: 2, exitCode: 0 },
      harnessResult: "done",
      result: {},
      ...more,
    }) as ContainerRunRecord;

  /** The services `checkout` takes: a project at /project, a store holding `record`, and git answering as `process` does. */
  function setUp(record: ContainerRunRecord, process: FakeProcess = new FakeProcess()) {
    const project = fakeProject(smallProject());
    return {
      fs: project.fs,
      moduleLoader: project.moduleLoader,
      env: FakeEnv({ cwd: project.dir }),
      runDataStore: new FakeRunDataStore({ containerRuns: [record] }),
      runtimeDocker: new FakeDockerService(new FakeClock()),
      process,
      random: new FakeRandom(),
      displayer: new FakeDisplayer(),
    };
  }

  /** Git answering for a repository at /project, whose fetch leaves FETCH_HEAD at `abc123`, with no branch yet. */
  const inRepository = () => {
    const args = ({ argv }: ProcessCall) => (argv[0] === "git" && argv[2] === "/project" ? argv.slice(3) : []);
    return new FakeProcess()
      .on((call) => args(call).includes("--absolute-git-dir"), { stdout: "/project/.git\n" })
      .on((call) => args(call).includes("FETCH_HEAD"), { stdout: "abc123\n" })
      .on((call) => args(call).includes("--verify"), { exitCode: 1 })
      .on((call) => args(call).length > 0, {});
  };

  test("makes a branch of the run's end state, from its postrun image, switches to it, and says so", async () => {
    const deps = setUp(recorded(), inRepository());
    deps.runtimeDocker.answerNext("outputOf", BUNDLE);

    const exitCode = await checkout(RUN_ID, {}, deps);

    expect({ printed: deps.displayer.printed, errors: deps.displayer.errors, exitCode }).toEqual({ printed: [`Checked out ${RUN_BRANCH}`], errors: [], exitCode: 0 });
    expect(deps.runtimeDocker.calls).toEqual(["pullingMissing", `outputOf thunderjar-postrun:${EXECUTION}-1-1`]);
    expect(deps.process.calls.map(({ argv }) => argv.slice(3).join(" ")).slice(-2)).toEqual([`branch ${RUN_BRANCH} abc123`, `switch --quiet ${RUN_BRANCH}`]);
  });

  test("shell: opens a shell in the run's postrun image, and returns its exit code, with no branch made", async () => {
    const deps = setUp(recorded());
    deps.runtimeDocker.answerNext("attach", 3);

    const exitCode = await checkout(RUN_ID, { shell: true }, deps);

    expect({ printed: deps.displayer.printed, errors: deps.displayer.errors, exitCode }).toEqual({ printed: [], errors: [], exitCode: 3 });
    expect(deps.runtimeDocker.calls).toEqual(["pullingMissing", `attach thunderjar-postrun:${EXECUTION}-1-1`]);
    expect(deps.process.calls).toEqual([]);
  });

  test.each([
    ["was purged", { postrunPurge: { purgedAt: "2026-10-03T00:00:00.000Z", from: "daemon" } }, "its postrun image was purged"],
    ["belongs to a run that never started", { execution: { startedAt: 1, finishedAt: 1, exitCode: null, failedToStart: "no such image" } }, "it never started"],
    ["was never made, the run abandoned", { execution: { startedAt: 1, finishedAt: 1, exitCode: null, abandoned: "running" } }, "it was abandoned: it has no postrun image"],
  ] as [string, Partial<ContainerRunRecord>, string][])("a run whose postrun image %s fails, with that reason, with or without shell", async (_, more, reason) => {
    for (const shell of [false, true]) {
      const deps = setUp(recorded(more), inRepository());

      const exitCode = await checkout(RUN_ID, { shell }, deps);

      expect({ printed: deps.displayer.printed, errors: deps.displayer.errors, exitCode }).toEqual({ printed: [], errors: [`Can't check out ${RUN_ID}: ${reason}.`], exitCode: 1 });
      expect(deps.runtimeDocker.calls).toEqual([]);
    }
  });

  test.each(["not-a-run-id", `${EXECUTION}-h00000000-i00`, `${EXECUTION}-h${HASH}-i01`])("%s names no recorded container run: it fails, saying what an ID is", async (id) => {
    const deps = setUp(recorded(), inRepository());

    const exitCode = await checkout(id, {}, deps);

    expect(exitCode).toBe(1);
    expect(deps.displayer.errors).toEqual([
      `Can't check out ${id}: no container run with that ID is recorded. Its ID is \`<execution>-h<permutation hash>-i<iteration>\`, as \`thunderjar show <execution>\` lists it.`,
    ]);
  });

  test("outside a git repository there's nowhere to make a branch: it fails, pointing at shell, before any container", async () => {
    const deps = setUp(recorded(), new FakeProcess().on(() => true, { exitCode: 128, stderr: "fatal: not a git repository" }));

    const exitCode = await checkout(RUN_ID, {}, deps);

    expect(exitCode).toBe(1);
    expect(deps.displayer.errors).toEqual([
      `Can't check out ${RUN_ID}: checkout makes a branch in the git repository it's run in, and /project isn't in one. Use --shell to look inside its postrun image instead.`,
    ]);
    expect(deps.runtimeDocker.calls).toEqual([]);
  });

  test("a postrun image Docker can't run fails with Docker's reason", async () => {
    const deps = setUp(recorded(), inRepository());
    deps.runtimeDocker.failNext("outputOf", new DockerContainerError("docker: Error response from daemon: No such image"));

    const exitCode = await checkout(RUN_ID, {}, deps);

    expect({ printed: deps.displayer.printed, errors: deps.displayer.errors, exitCode }).toEqual({
      printed: [],
      errors: [`Can't check out ${RUN_ID}: docker: Error response from daemon: No such image.`],
      exitCode: 1,
    });
  });

  test("a branch already there at another commit fails with that reason", async () => {
    const process = new FakeProcess()
      .on(({ argv }) => argv.includes("--absolute-git-dir"), { stdout: "/project/.git\n" })
      .on(({ argv }) => argv.includes("FETCH_HEAD") && argv.includes("rev-parse"), { stdout: "abc123\n" })
      .on(({ argv }) => argv.includes("--verify"), { stdout: "fff999\n" })
      .on(() => true, {});
    const deps = setUp(recorded(), process);

    const exitCode = await checkout(RUN_ID, {}, deps);

    expect(exitCode).toBe(1);
    expect(deps.displayer.errors).toEqual([`Can't check out ${RUN_ID}: branch ${RUN_BRANCH} already exists, at another commit.`]);
  });
});
