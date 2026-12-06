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
import { FakeDockerService } from "../../services/Docker/FakeDockerService.ts";
import { FakeFs } from "../../services/Fs/FakeFs.ts";
import { FakeProcess, type ProcessCall } from "../../services/Process/FakeProcess.ts";
import { FakeRandom } from "../../services/Random/FakeRandom.ts";
import type { ContainerRunRecord } from "../../services/RunDataStore/RunDataStore.ts";
import { CheckoutError, checkoutBundle, endStateBundle, gitDir, openShell } from "./checkout.ts";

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
