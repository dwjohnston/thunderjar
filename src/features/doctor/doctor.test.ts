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

// `doctor`, on a project held in memory, with two fake Docker daemons that see one registry.
import { describe, expect, test } from "bun:test";
import { ConfigError } from "../../domain/config/problems.ts";
import { declareConfig, postgresStore, sqliteStore } from "../../export/declarations.ts";
import { FakeClock } from "../../services/Clock/FakeClock.ts";
import { FakeDisplayer } from "../../services/Displayer/FakeDisplayer.ts";
import { DockerBuildError, DockerLoginError, DockerPullError, DockerPushError, DockerUnavailableError } from "../../services/Docker/dockerCli.ts";
import { FakeDockerService } from "../../services/Docker/FakeDockerService.ts";
import { FakeEnv } from "../../services/Env/FakeEnv.ts";
import { FakeProcess } from "../../services/Process/FakeProcess.ts";
import { FakeRandom } from "../../services/Random/FakeRandom.ts";
import { FakeRunDataStore } from "../../services/RunDataStore/FakeRunDataStore.ts";
import { RunDataStoreError } from "../../services/RunDataStore/RunDataStore.ts";
import { fakeProject, smallProject } from "../../testing/fakeProject.ts";
import { doctor } from "./doctor.ts";
import { PROBE_IMAGE } from "./runtimeProbe.ts";

const REPOSITORY = "ghcr.io/acme/thunderjar-images";
const PROBE = `${REPOSITORY}:thunderjar-doctor`;
const SQLITE = sqliteStore({ path: "./.thunderjar/.data/runs.sqlite" });

/** Images stay local, and containers run locally. */
const LOCAL = declareConfig({ imageStore: null, runDataStore: SQLITE });
/** Images go to a registry, and containers run on another Docker host. */
const REMOTE = declareConfig({ imageStore: { repository: REPOSITORY }, runDataStore: SQLITE, runtime: { command: ["docker", "--context", "cloud"] } });

const RUNTIME_LINES = ["Runtime: `docker --context cloud`", `  Building ${PROBE_IMAGE} ... ok`, `  Pushing ${PROBE} ... ok`, `  Pulling through the runtime ${PROBE} ... ok`];

/** A project whose config is `config`, and what `doctor` is given to check it. */
function deps(config: unknown) {
  const clock = new FakeClock();
  const registry = new Set<string>();
  return {
    ...fakeProject({ ...smallProject(), config }),
    env: FakeEnv({ cwd: "/project" }),
    displayer: new FakeDisplayer(),
    hostDocker: new FakeDockerService(clock, registry),
    runtimeDocker: new FakeDockerService(clock, registry),
    runDataStore: new FakeRunDataStore(),
    runDataStoreLocation: async () => "Postgres at $THUNDERJAR_DB_URL",
    process: new FakeProcess().on(({ argv }) => argv[0] === "rm", {}),
    random: new FakeRandom(clock),
  };
}

describe("doctor", () => {
  test("with no image store or runtime: says everything runs locally, and asks Docker nothing", async () => {
    const d = deps(LOCAL);

    expect(await doctor({}, d)).toBe(0);

    expect(d.displayer.printed).toEqual(["Config ... ok", "Image store ... none: images stay in the local Docker daemon", "Runtime ... none: containers run on the local Docker daemon"]);
    expect(d.displayer.errors).toEqual([]);
    expect(d.displayer.json).toEqual([]);
    expect(d.hostDocker.calls).toEqual([]);
    expect(d.runtimeDocker.calls).toEqual([]);
  });

  test("with an image store and no runtime: checks the login, and probes nothing", async () => {
    const d = deps(declareConfig({ imageStore: { repository: REPOSITORY }, runDataStore: SQLITE }));

    expect(await doctor({}, d)).toBe(0);

    expect(d.displayer.printed).toEqual(["Config ... ok", `Docker login for ${REPOSITORY} ... ok`, "Runtime ... none: containers run on the local Docker daemon"]);
    expect(d.hostDocker.calls).toEqual(["checkLogin ghcr.io"]);
  });

  test("with a remote runtime: builds and pushes a probe on the host, then pulls it through the runtime", async () => {
    const d = deps(REMOTE);

    expect(await doctor({}, d)).toBe(0);

    expect(d.displayer.printed).toEqual(["Config ... ok", `Docker login for ${REPOSITORY} ... ok`, ...RUNTIME_LINES, "The runtime can run images from the image store."]);
    expect(d.displayer.errors).toEqual([]);
    expect(d.hostDocker.calls).toEqual(["checkLogin ghcr.io", `build ${PROBE_IMAGE}`, `push ${PROBE_IMAGE} ${PROBE}`]);
    expect(d.runtimeDocker.calls).toEqual([`pull ${PROBE}`]);
    expect([...d.hostDocker.registry]).toEqual([PROBE]);
  });

  test("when the runtime can't pull: fails, saying what to check", async () => {
    const d = deps(REMOTE);
    d.runtimeDocker.failNext("pull", new DockerPullError(`pull access denied for ${PROBE}`, PROBE));

    expect(await doctor({}, d)).toBe(1);

    expect(d.displayer.printed.at(-1)).toBe(`  Pulling through the runtime ${PROBE} ... failed`);
    expect(d.displayer.errors).toEqual([
      `The runtime couldn't pull from the image store: pull access denied for ${PROBE}\nMake sure the runtime can reach the registry and is logged in to it.`,
    ]);
  });

  test("without a Docker login on the host: fails before building anything", async () => {
    const d = deps(REMOTE);
    d.hostDocker.failNext("checkLogin", new DockerLoginError("not logged in"));

    expect(await doctor({}, d)).toBe(1);

    expect(d.displayer.printed).toEqual(["Config ... ok", `Docker login for ${REPOSITORY} ... failed`]);
    expect(d.displayer.errors).toEqual([`Can't push to ${REPOSITORY}: no valid Docker login for ghcr.io (not logged in). Run \`docker login ghcr.io\`.`]);
    expect(d.hostDocker.calls).toEqual(["checkLogin ghcr.io"]);
    expect(d.runtimeDocker.calls).toEqual([]);
  });

  test("when Docker can't be reached: fails, saying so", async () => {
    const d = deps(REMOTE);
    d.hostDocker.failNext("checkLogin", new DockerUnavailableError("Cannot connect to the Docker daemon"));

    expect(await doctor({}, d)).toBe(1);

    expect(d.displayer.errors).toEqual(["Docker can't be reached: Cannot connect to the Docker daemon"]);
  });

  test.each([
    ["build", new DockerBuildError("no space left on device", PROBE_IMAGE), `  Building ${PROBE_IMAGE} ... failed`, "Building the probe image failed: no space left on device"],
    ["push", new DockerPushError("denied", PROBE), `  Pushing ${PROBE} ... failed`, "Pushing the probe image to the image store failed: denied"],
  ] as const)("when the probe's %s fails: fails at that step, and the runtime pulls nothing", async (step, error, line, message) => {
    const d = deps(REMOTE);
    d.hostDocker.failNext(step, error);

    expect(await doctor({}, d)).toBe(1);

    expect(d.displayer.printed.at(-1)).toBe(line);
    expect(d.displayer.errors).toEqual([message]);
    expect(d.runtimeDocker.calls).toEqual([]);
  });

  test("an error that isn't a failed check is thrown, not reported", async () => {
    const d = deps(REMOTE);
    d.hostDocker.failNext("checkLogin", new TypeError("a bug"));

    await expect(doctor({}, d)).rejects.toThrow("a bug");
    expect(d.displayer.errors).toEqual([]);
  });

  test("a config that doesn't load throws a ConfigError, with nothing checked", async () => {
    const d = deps({ imageStore: null });

    await expect(doctor({}, d)).rejects.toBeInstanceOf(ConfigError);
    expect(d.displayer.printed).toEqual([]);
  });
});

describe("doctor, with a Postgres run data store", () => {
  const POSTGRES = declareConfig({ imageStore: null, runDataStore: postgresStore({ urlEnv: "THUNDERJAR_DB_URL" }) });

  test("that can be used: checks it, by where it is", async () => {
    const d = deps(POSTGRES);

    expect(await doctor({ json: true }, d)).toBe(0);

    expect(d.displayer.printed.slice(0, 2)).toEqual(["Config ... ok", "Run data store, Postgres at $THUNDERJAR_DB_URL ... ok"]);
    expect((d.displayer.json[0] as { checks: unknown[] }).checks[1]).toEqual({ check: "runDataStore", status: "ok", target: "Postgres at $THUNDERJAR_DB_URL" });
  });

  test("whose tables aren't set up: fails, with the store's reason, and checks nothing after it", async () => {
    const d = deps(POSTGRES);
    const reason = "Thunderjar's tables in the thunderjar schema aren't set up, or were set up before migrations.\nRun `thunderjar db migrate` with THUNDERJAR_DB_URL_ADMIN set, to set them up.";
    d.runDataStore.failure = new RunDataStoreError("Postgres at $THUNDERJAR_DB_URL", reason);

    expect(await doctor({}, d)).toBe(1);

    expect(d.displayer.printed).toEqual(["Config ... ok", "Run data store, Postgres at $THUNDERJAR_DB_URL ... failed"]);
    expect(d.displayer.errors).toEqual([reason]);
  });

  test("a SQLite store isn't checked: it creates its own tables", async () => {
    const d = deps(LOCAL);
    d.runDataStore.failure = new RunDataStoreError("/project/.thunderjar/.data/runs.sqlite", "not a store");

    expect(await doctor({}, d)).toBe(0);
  });
});

describe("doctor, with json", () => {
  test("with no image store or runtime: each check as JSON, after its lines", async () => {
    const d = deps(LOCAL);

    expect(await doctor({ json: true }, d)).toBe(0);

    expect(d.displayer.json).toEqual([
      {
        ok: true,
        checks: [
          { check: "config", status: "ok" },
          { check: "imageStore", status: "none" },
          { check: "runtime", status: "none" },
        ],
      },
    ]);
    expect(d.displayer.printed[0]).toBe("Config ... ok");
  });

  test("with a remote runtime: the image store and runtime checked, by what they are", async () => {
    const d = deps(REMOTE);

    expect(await doctor({ json: true }, d)).toBe(0);

    expect(d.displayer.json).toEqual([
      {
        ok: true,
        checks: [
          { check: "config", status: "ok" },
          { check: "imageStore", status: "ok", target: REPOSITORY },
          { check: "runtime", status: "ok", target: "docker --context cloud" },
        ],
      },
    ]);
  });

  test("when the runtime can't pull: that check failed, with why, and exit code 1", async () => {
    const d = deps(REMOTE);
    d.runtimeDocker.failNext("pull", new DockerPullError("pull access denied", PROBE));

    expect(await doctor({ json: true }, d)).toBe(1);

    const report = d.displayer.json[0] as { ok: boolean; checks: unknown[] };
    expect(report.ok).toBe(false);
    expect(report.checks.at(-1)).toEqual({
      check: "runtime",
      status: "failed",
      target: "docker --context cloud",
      error: "The runtime couldn't pull from the image store: pull access denied\nMake sure the runtime can reach the registry and is logged in to it.",
    });
    expect(d.displayer.errors).toHaveLength(1);
  });
});
