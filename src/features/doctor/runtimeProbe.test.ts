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
import { DockerBuildError } from "../../services/Docker/dockerCli.ts";
import { FakeDockerService } from "../../services/Docker/FakeDockerService.ts";
import { FakeFs } from "../../services/Fs/FakeFs.ts";
import { FakeProcess } from "../../services/Process/FakeProcess.ts";
import { FakeRandom } from "../../services/Random/FakeRandom.ts";
import { PROBE_DOCKERFILE, PROBE_IMAGE, probeRuntime } from "./runtimeProbe.ts";

const STORE = { repository: "ghcr.io/acme/images" };
const REFERENCE = "ghcr.io/acme/images:thunderjar-doctor";

/** Two daemons that see one registry, and a machine whose temporary folder is /tmp/example. */
function fakes() {
  const clock = new FakeClock();
  const registry = new Set<string>();
  return {
    hostDocker: new FakeDockerService(clock, registry),
    runtimeDocker: new FakeDockerService(clock, registry),
    fs: new FakeFs(),
    process: new FakeProcess().on(({ argv }) => argv[0] === "rm", {}),
    env: { cwd: "/project", variables: { TMPDIR: "/tmp/example" } },
    random: new FakeRandom(clock),
  };
}

describe("probeRuntime", () => {
  test("the host builds and pushes the probe, the runtime pulls it, and each step is announced", async () => {
    const deps = fakes();
    const steps: string[] = [];

    await probeRuntime(deps, STORE, { onStep: (step, target) => steps.push(`${step} ${target}`), onStepDone: (step) => steps.push(`${step} done`) });

    expect(deps.hostDocker.calls).toEqual([`build ${PROBE_IMAGE}`, `push ${PROBE_IMAGE} ${REFERENCE}`]);
    expect(deps.runtimeDocker.calls).toEqual([`pull ${REFERENCE}`]);
    expect(steps).toEqual([`build ${PROBE_IMAGE}`, "build done", `push ${REFERENCE}`, "push done", `pull ${REFERENCE}`, "pull done"]);
  });

  test("the probe's build context is a folder of its own under the temporary folder, removed once it's built", async () => {
    const deps = fakes();

    await probeRuntime(deps, STORE);

    const contextDir = deps.hostDocker.buildContexts.get(PROBE_IMAGE) as string;
    expect(contextDir).toMatch(/^\/tmp\/example\/thunderjar-probe-[0-9a-f-]{36}$/);
    expect(deps.fs.files()).toEqual({ [`${contextDir}/Dockerfile`]: PROBE_DOCKERFILE, [`${contextDir}/probe.txt`]: "thunderjar doctor\n" });
    expect(deps.process.calls).toEqual([{ argv: ["rm", "-rf", contextDir] }]);
  });

  test("a build that fails throws, with nothing pushed or pulled, and its build context still removed", async () => {
    const deps = fakes();
    deps.hostDocker.failNext("build", new DockerBuildError("no space left on device", PROBE_IMAGE));

    expect(probeRuntime(deps, STORE)).rejects.toThrow("no space left on device");
    await deps.clock.advance(0);

    expect(deps.hostDocker.calls).toEqual([`build ${PROBE_IMAGE}`]);
    expect(deps.runtimeDocker.calls).toEqual([]);
    expect(deps.process.calls.map(({ argv }) => argv.slice(0, 2))).toEqual([["rm", "-rf"]]);
  });
});
