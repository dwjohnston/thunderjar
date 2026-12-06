// The measurement context, over the real DockerService running the fake Docker: a measurement container from a postrun image
// the fake made by running and committing a container, as `run` does.
import { describe, expect, test } from "bun:test";
import { FakeClock } from "../services/Clock/FakeClock.ts";
import { DockerContainerError } from "../services/Docker/dockerCli.ts";
import { FakeDockerService } from "../services/Docker/FakeDockerService.ts";
import { dockerOver } from "../services/Docker/testing/dockerOver.ts";
import { fakeDocker } from "../services/Docker/testing/fakeDocker.ts";
import { openMeasurementContext } from "./measurementContext.ts";

const NO_REPLY = { outcome: "unavailable", reason: "its harness has no collectReply" } as const;
const RECORDED = { harnessResult: "", reply: NO_REPLY, replies: [NO_REPLY] };

/** The fake Docker, with a postrun image `tj-postrun:x-1-1` holding what `script` wrote, and the real DockerService over it. */
async function postrunImage(script: string) {
  const docker = await fakeDocker({ images: ["tj-prerun:aaaaaaaa"] });
  const service = dockerOver(docker.env);
  await service.run("tj-prerun:aaaaaaaa", "tj-run-x-1-1", script);
  await service.commit("tj-run-x-1-1", "tj-postrun:x-1-1", "tj-prerun:aaaaaaaa");
  await service.removeContainer("tj-run-x-1-1");
  return Object.assign(docker, { service });
}

describe("openMeasurementContext", () => {
  test("reads, globs and runs commands in a container from the postrun image, in /workspace", async () => {
    await using docker = await postrunImage("mkdir -p src && echo one > src/isPrime.ts && echo two > README.md && touch .hidden.ts");
    const ctx = await openMeasurementContext("tj-postrun:x-1-1", "tj-run-x-1-1-measure-1", { harnessResult: "the result", reply: NO_REPLY, replies: [NO_REPLY] }, docker.service);

    try {
      expect(ctx.workdir).toBe("/workspace");
      expect(ctx.harnessResult).toBe("the result");
      expect(await ctx.glob("**/*.ts")).toEqual([".hidden.ts", "src/isPrime.ts"]);
      expect(await ctx.glob("**/isPrime.ts")).toEqual(["src/isPrime.ts"]);
      expect(await ctx.glob("*.ts")).toEqual([".hidden.ts"]);
      expect(await ctx.readFile("src/isPrime.ts")).toBe("one\n");
      expect(await ctx.exec("cat README.md; echo oops >&2; exit 4")).toEqual({ stdout: "two\n", stderr: "oops\n", exitCode: 4 });
      await expect(ctx.readFile("missing.ts")).rejects.toThrow(/^can't read missing\.ts: /);
    } finally {
      await ctx.close();
    }
    expect(await docker.containers()).toEqual([]);
    // One `docker run`, its shell sent each command: no `docker exec`, and no `docker rm`, as it removes itself.
    expect((await docker.commands()).filter((command) => command.includes("-measure-1"))[0]).toStartWith(
      "docker run --rm --interactive --name tj-run-x-1-1-measure-1 --pull never --entrypoint sh tj-postrun:x-1-1 -c ",
    );
    expect((await docker.commands()).filter((command) => / (exec|rm) /.test(command) && command.includes("-measure-"))).toEqual([]);
  });

  test("writes files, folders and all, which only that container sees", async () => {
    await using docker = await postrunImage("echo one > isPrime.ts");
    const first = await openMeasurementContext("tj-postrun:x-1-1", "tj-run-x-1-1-measure-1", RECORDED, docker.service);
    try {
      await first.writeFile("src/deep/isPrime.test.ts", "it's 'quoted'\nand $HOME\n");
      expect(await first.readFile("src/deep/isPrime.test.ts")).toBe("it's 'quoted'\nand $HOME\n");
      expect(await first.glob("**/*.ts")).toEqual(["isPrime.ts", "src/deep/isPrime.test.ts"]);
    } finally {
      await first.close();
    }

    const second = await openMeasurementContext("tj-postrun:x-1-1", "tj-run-x-1-1-measure-2", RECORDED, docker.service);
    try {
      expect(await second.glob("**/*.ts")).toEqual(["isPrime.ts"]);
    } finally {
      await second.close();
    }
  });

  test("throws a DockerContainerError, and leaves no container, when the container can't be started", async () => {
    await using docker = await fakeDocker();

    const error = await openMeasurementContext("tj-postrun:missing", "tj-run-x-1-1-measure-1", RECORDED, dockerOver(docker.env)).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(DockerContainerError);
    expect((error as Error).message).toBe("docker: Error response from daemon: No such image: tj-postrun:missing");
    expect(await docker.containers()).toEqual([]);
  });

  test("passes the run's secret variables in by name, and starts where the image's working directory is", async () => {
    const docker = new FakeDockerService(new FakeClock()).onShell(({ command }) => (command === "cat -- 'notes.txt'" ? { stdout: "buy milk\n" } : undefined));
    docker.shellWorkdir = "/home/example/project";

    const ctx = await openMeasurementContext("example-postrun:1", "example-measure-1", RECORDED, docker, ["API_KEY"]);

    expect(ctx.workdir).toBe("/home/example/project");
    expect(await ctx.readFile("notes.txt")).toBe("buy milk\n");
    await ctx.close();
    expect(docker.calls).toEqual(["openShellSession example-postrun:1 example-measure-1"]);
    expect({ env: docker.shellEnv.get("example-measure-1"), closed: docker.closedSessions }).toEqual({ env: ["API_KEY"], closed: ["example-measure-1"] });
  });
});
