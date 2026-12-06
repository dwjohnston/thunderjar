import { describe, expect, test } from "bun:test";
import { copyScenarioProject, thunderjar } from "../../../testing/cli.ts";
import { fakeDocker } from "../../../services/Docker/testing/fakeDocker.ts";
import { scenario } from "../../../testing/scenario.ts";
import { usePostgres } from "../run/runTestSupport.ts";

const REPOSITORY = "ghcr.io/acme/thunderjar-images";
const PROBE = `${REPOSITORY}:thunderjar-doctor`;
const REMOTE = "docker --context cloud";

// Only with THUNDERJAR_POSTGRES_URL set to a Postgres it may create schemas in.
describe.skipIf(!Bun.env.THUNDERJAR_POSTGRES_URL)("doctor with a postgresStore", () => {
  test("whose tables aren't set up: fails, saying to run db migrate", async () => {
    await using copy = await copyScenarioProject("0202");
    const schema = `tj_test_${crypto.randomUUID().replaceAll("-", "")}`;
    await usePostgres(copy.dir, schema);
    await using docker = await fakeDocker();

    const { stdout, stderr, exitCode } = await thunderjar(copy.dir, ["doctor"], { env: { ...docker.env, THUNDERJAR_DB_URL: Bun.env.THUNDERJAR_POSTGRES_URL! } });

    expect({ stdout, stderr, exitCode }).toEqual({
      stdout: "Config ... ok\nRun data store, Postgres at $THUNDERJAR_DB_URL ... failed\n",
      stderr: `Error: Thunderjar's tables in the ${schema} schema aren't set up, or were set up before migrations.\nRun \`thunderjar db migrate\` with THUNDERJAR_DB_URL_ADMIN set, to set them up.\n`,
      exitCode: 1,
    });
  });
});

describe("doctor", () => {
  test("0201, with no image store or runtime: says everything runs locally, and asks Docker nothing", async () => {
    await using docker = await fakeDocker();

    const { stdout, stderr, exitCode } = await thunderjar(scenario("0201"), ["doctor"], { env: docker.env });

    expect(stderr).toBe("");
    expect(exitCode).toBe(0);
    expect(stdout).toBe(`Config ... ok
Image store ... none: images stay in the local Docker daemon
Runtime ... none: containers run on the local Docker daemon
`);
    expect(await docker.commands()).toEqual([]);
  });

  test("0211 remote runtime: builds and pushes a probe locally, then pulls it through the runtime", async () => {
    await using docker = await fakeDocker({ loggedIn: ["ghcr.io"] });

    const { stdout, stderr, exitCode } = await thunderjar(scenario("0211"), ["doctor"], { env: docker.env });

    expect(stderr).toBe("");
    expect(exitCode).toBe(0);
    expect(stdout).toBe(`Config ... ok
Docker login for ${REPOSITORY} ... ok
Runtime: \`<REPO>/src/services/Docker/testing/fakeDocker.ts --context cloud\`
  Building thunderjar-doctor:probe ... ok
  Pushing ${PROBE} ... ok
  Pulling through the runtime ${PROBE} ... ok
The runtime can run images from the image store.
`);
    const commands = await docker.commands();
    expect(commands.filter((command) => command.startsWith(REMOTE))).toEqual([`${REMOTE} pull --quiet ${PROBE}`]);
    expect(await docker.pushed()).toEqual([PROBE]);
  });

  test("0211, when the runtime can't pull: fails, saying what to check", async () => {
    await using docker = await fakeDocker({ loggedIn: ["ghcr.io"], pullDenied: true });

    const { stdout, stderr, exitCode } = await thunderjar(scenario("0211"), ["doctor"], { env: docker.env });

    expect(stdout).toEndWith(`  Pulling through the runtime ${PROBE} ... failed\n`);
    expect(stderr).toBe(`Error: The runtime couldn't pull from the image store: Error response from daemon: pull access denied for ${PROBE}, repository does not exist or may require 'docker login'
Make sure the runtime can reach the registry and is logged in to it.
`);
    expect(exitCode).toBe(1);
  });

  test("0211, without a local docker login: fails before building anything", async () => {
    await using docker = await fakeDocker();

    const { stdout, stderr, exitCode } = await thunderjar(scenario("0211"), ["doctor"], { env: docker.env });

    expect(stdout).toBe(`Config ... ok\nDocker login for ${REPOSITORY} ... failed\n`);
    expect(stderr).toStartWith(`Error: Can't push to ${REPOSITORY}: no valid Docker login for ghcr.io`);
    expect(exitCode).toBe(1);
    expect(await docker.commands()).toEqual(["docker login ghcr.io"]);
  });
});

describe("doctor --json", () => {
  test("0201: each check as JSON, with its lines on stderr", async () => {
    await using docker = await fakeDocker();

    const { stdout, stderr, exitCode } = await thunderjar(scenario("0201"), ["doctor", "--json"], { env: docker.env });

    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toEqual({
      ok: true,
      checks: [
        { check: "config", status: "ok" },
        { check: "imageStore", status: "none" },
        { check: "runtime", status: "none" },
      ],
    });
    expect(stderr).toContain("Config ... ok\n");
  });

  test("0211: the image store and runtime checked, by what they are", async () => {
    await using docker = await fakeDocker({ loggedIn: ["ghcr.io"] });

    const { stdout, exitCode } = await thunderjar(scenario("0211"), ["doctor", "--json"], { env: docker.env });

    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toEqual({
      ok: true,
      checks: [
        { check: "config", status: "ok" },
        { check: "imageStore", status: "ok", target: REPOSITORY },
        { check: "runtime", status: "ok", target: "<REPO>/src/services/Docker/testing/fakeDocker.ts --context cloud" },
      ],
    });
  });

  test("0211, when the runtime can't pull: that check failed, with why, and exit code 1", async () => {
    await using docker = await fakeDocker({ loggedIn: ["ghcr.io"], pullDenied: true });

    const { stdout, stderr, exitCode } = await thunderjar(scenario("0211"), ["doctor", "--json"], { env: docker.env });

    expect(exitCode).toBe(1);
    const report = JSON.parse(stdout);
    expect(report.ok).toBe(false);
    expect(report.checks.at(-1)).toEqual({
      check: "runtime",
      status: "failed",
      target: "<REPO>/src/services/Docker/testing/fakeDocker.ts --context cloud",
      error: expect.stringMatching(/^The runtime couldn't pull from the image store/),
    });
    expect(stderr).toContain("Error: The runtime couldn't pull from the image store");
  });
});
