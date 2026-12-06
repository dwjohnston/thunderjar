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
import { FakeClock } from "../../../services/Clock/FakeClock.ts";
import { DockerBuildError } from "../../../services/Docker/dockerCli.ts";
import { FakeDockerService } from "../../../services/Docker/FakeDockerService.ts";
import { FakeFs } from "../../../services/Fs/FakeFs.ts";
import { FakeProcess } from "../../../services/Process/FakeProcess.ts";
import { FakeRandom } from "../../../services/Random/FakeRandom.ts";
import type { HashedPermutation } from "../../../domain/config/permutations.ts";
import { buildPrerunImage } from "./prerunBuilds.ts";

const ROOT = "/project/.thunderjar";
const IMAGE = "thunderjar-prerun:abc";
const PERMUTATION = { baseImage: "node", codeState: "empty", promptSet: "none", harnessModel: "claude-code/opus", dockerfile: "FROM node:24\n" } as HashedPermutation;

/** A project whose code state and harness have files to copy, on a machine whose temporary folder is /tmp/example. */
function fakes() {
  const clock = new FakeClock();
  return {
    runtimeDocker: new FakeDockerService(clock),
    fs: new FakeFs({
      [`${ROOT}/parameters/codeStates/empty/files/README.md`]: "# Example\n",
      [`${ROOT}/parameters/harnessModels/claude-code/files/settings.json`]: "{}\n",
      [`${ROOT}/parameters/promptSets/none/index.ts`]: "export default {};\n",
    }),
    process: new FakeProcess().on(({ argv }) => argv[0] === "cp" || argv[0] === "rm", {}),
    env: { cwd: "/project", variables: { TMPDIR: "/tmp/example" } },
    random: new FakeRandom(clock),
  };
}

describe("buildPrerunImage", () => {
  test("builds from a context of its own: the Dockerfile, and the files/ folder of each parameter that has one, by role", async () => {
    const deps = fakes();
    const announced: string[] = [];

    await buildPrerunImage(deps, ROOT, { permutation: PERMUTATION, image: IMAGE }, { onBuilding: (image) => announced.push(`building ${image}`), onBuilt: (image) => announced.push(`built ${image}`) });

    const contextDir = deps.runtimeDocker.buildContexts.get(IMAGE) as string;
    expect(contextDir).toMatch(/^\/tmp\/example\/thunderjar-build-[0-9a-f-]{36}$/);
    expect(await deps.fs.readText(`${contextDir}/Dockerfile`)).toBe("FROM node:24\n");
    expect(deps.process.calls.map(({ argv }) => argv)).toEqual([
      ["cp", "-RL", `${ROOT}/parameters/codeStates/empty/files/.`, `${contextDir}/parameters/codeState`],
      ["cp", "-RL", `${ROOT}/parameters/harnessModels/claude-code/files/.`, `${contextDir}/parameters/harness`],
      ["rm", "-rf", contextDir],
    ]);
    expect(deps.runtimeDocker.calls).toEqual([`build ${IMAGE}`]);
    expect(announced).toEqual([`building ${IMAGE}`, `built ${IMAGE}`]);
  });

  test("a build that fails throws, and its context is still removed", async () => {
    const deps = fakes();
    deps.runtimeDocker.failNext("build", new DockerBuildError("no such base image", IMAGE));

    const error = await buildPrerunImage(deps, ROOT, { permutation: PERMUTATION, image: IMAGE }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(DockerBuildError);
    expect(deps.process.calls.at(-1)?.argv.slice(0, 2)).toEqual(["rm", "-rf"]);
  });
});
