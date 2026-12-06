// The real DockerService, running the fake Docker in place of `docker`, and the pure helpers under it.
import { expect, test } from "bun:test";
import { $ } from "bun";
import { buildFailureReason, DockerBuildError, DockerContainerError, DockerLoginError, DockerPushError, DockerUnavailableError, firstFileOf, reasonOf, scrubbedEnvChanges } from "./dockerCli.ts";
import { dockerOver, TEST_TMP } from "./testing/dockerOver.ts";
import { FAKE_DOCKER, fakeDocker } from "./testing/fakeDocker.ts";

test("imagesIn lists the tagged images of one repository, in one command", async () => {
  await using docker = await fakeDocker({ images: ["tj-prerun:aaaaaaaa", "tj-prerun:bbbbbbbb", "tj-postrun:x-1-1", "other-prerun:cccccccc"] });
  const service = dockerOver(docker.env);

  expect(await service.imagesIn("tj-prerun")).toEqual(new Set(["tj-prerun:aaaaaaaa", "tj-prerun:bbbbbbbb"]));
  expect(await docker.commands()).toEqual(["docker image ls --format {{.Repository}}:{{.Tag}} tj-prerun"]);
});

test("imagesIn throws a DockerUnavailableError with Docker's reason when the daemon can't be reached", async () => {
  await using docker = await fakeDocker({ unreachable: true });
  const service = dockerOver(docker.env);

  const error = await service.imagesIn("tj-prerun").catch((e: unknown) => e);
  expect(error).toBeInstanceOf(DockerUnavailableError);
  expect((error as Error).message).toBe(
    "Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?",
  );
});

test("imagesIn throws a DockerUnavailableError when there's no docker command", async () => {
  const service = dockerOver({}, { command: [`${FAKE_DOCKER}.missing`] });

  await expect(service.imagesIn("tj-prerun")).rejects.toBeInstanceOf(DockerUnavailableError);
});

test("buildImage builds the context's Dockerfile and tags the image", async () => {
  await using docker = await fakeDocker();
  const service = dockerOver(docker.env);
  const context = `${TEST_TMP}/thunderjar-context-${crypto.randomUUID()}`;
  await Bun.write(`${context}/Dockerfile`, "FROM scratch\n");

  try {
    await service.build(context, "tj-prerun:aaaaaaaa");
  } finally {
    await $`rm -rf ${context}`.quiet();
  }

  expect(await docker.commands()).toEqual([`docker build -t tj-prerun:aaaaaaaa ${context}`]);
  expect(await service.imagesIn("tj-prerun")).toEqual(new Set(["tj-prerun:aaaaaaaa"]));
});

test("buildImage throws a DockerBuildError with Docker's reason when the build fails", async () => {
  await using docker = await fakeDocker({ failing: ["tj-prerun:aaaaaaaa"] });
  const service = dockerOver(docker.env);
  const context = `${TEST_TMP}/thunderjar-context-${crypto.randomUUID()}`;
  await Bun.write(`${context}/Dockerfile`, "FROM scratch\n");

  const error = await service.build(context, "tj-prerun:aaaaaaaa").catch((e: unknown) => e);
  await $`rm -rf ${context}`.quiet();

  expect(error).toBeInstanceOf(DockerBuildError);
  expect((error as Error).message).toBe(
    'ERROR: failed to build: process "/bin/sh -c exit 1" did not complete successfully: exit code: 1',
  );
  expect(await service.imagesIn("tj-prerun")).toEqual(new Set());
});

test("a container runs its script, its files can be read, and it can be committed and removed", async () => {
  await using docker = await fakeDocker({ images: ["tj-prerun:aaaaaaaa"] });
  const service = dockerOver(docker.env);

  await service.run("tj-prerun:aaaaaaaa", "tj-run-1", "mkdir -p /thunderjar && echo hi > /thunderjar/out.txt");

  expect(await service.readFile("tj-run-1", "/thunderjar/out.txt")).toBe("hi\n");
  expect(await service.readFile("tj-run-1", "/thunderjar/missing.txt")).toBeUndefined();
  await service.commit("tj-run-1", "tj-postrun:x-1-1", "tj-prerun:aaaaaaaa");
  await service.removeContainer("tj-run-1");
  expect(await docker.images()).toEqual(["tj-prerun:aaaaaaaa", "tj-postrun:x-1-1"]);
  expect(await docker.containers()).toEqual([]);
});

test("a variable a container was run with is blank in its postrun image, and its value on no command line but `docker run`", async () => {
  await using docker = await fakeDocker({ images: ["tj-prerun:aaaaaaaa"] });
  const service = dockerOver({ ...docker.env, TJ_TEST_SECRET: "secret-from-env" });

  await service.run("tj-prerun:aaaaaaaa", "tj-run-1", "true", {
    env: ["TJ_TEST_SECRET"],
    runOptions: ["-e", "RUN_OPTION_SECRET=secret-from-run-options"],
  });
  await service.commit("tj-run-1", "tj-postrun:x-1-1", "tj-prerun:aaaaaaaa");

  expect(await docker.envOf("tj-postrun:x-1-1")).toEqual(["TJ_TEST_SECRET=", "RUN_OPTION_SECRET="]);
  const commands = (await docker.commands()).filter((command) => !command.startsWith("docker run"));
  expect(commands.join("\n")).not.toContain("secret");
  await service.removeContainer("tj-run-1");
});

test("a variable of the prerun image overridden at run time has the prerun image's value in the postrun image", async () => {
  await using docker = await fakeDocker({ images: ["tj-prerun:aaaaaaaa"], env: { "tj-prerun:aaaaaaaa": ["OVERRIDDEN=image value"] } });
  const service = dockerOver(docker.env);

  await service.run("tj-prerun:aaaaaaaa", "tj-run-1", "true", { runOptions: ["--env", "OVERRIDDEN=secret-override"] });
  await service.commit("tj-run-1", "tj-postrun:x-1-1", "tj-prerun:aaaaaaaa");

  expect(await docker.envOf("tj-postrun:x-1-1")).toEqual(["OVERRIDDEN=image value"]);
  await service.removeContainer("tj-run-1");
});

/** Values a Dockerfile's ENV would mangle, unless quoted and escaped. */
const AWKWARD_VALUE = `he said "hi" to $HOME and \${USER:-x}, 'quoted', a \\ backslash, \`ls\`, 100% and\ta tab`;

test("a prerun image's value with quotes, `$` and a backslash comes back byte for byte in the postrun image", async () => {
  await using docker = await fakeDocker({ images: ["tj-prerun:aaaaaaaa"], env: { "tj-prerun:aaaaaaaa": [`ODD=${AWKWARD_VALUE}`] } });
  const service = dockerOver(docker.env);

  await service.run("tj-prerun:aaaaaaaa", "tj-run-1", "true");
  await service.commit("tj-run-1", "tj-postrun:x-1-1", "tj-prerun:aaaaaaaa");

  expect(await docker.envOf("tj-postrun:x-1-1")).toEqual([`ODD=${AWKWARD_VALUE}`]);
  await service.removeContainer("tj-run-1");
});

test("scrubbedEnvChanges blanks every variable the image doesn't set, and gives back the image's own values", () => {
  expect(scrubbedEnvChanges(["PATH=/usr/bin:/bin", "EMPTY=", `ODD=${AWKWARD_VALUE}`], ["PATH", "EMPTY", "ODD", "API_KEY", "FROM_RUN_OPTIONS", "API_KEY"])).toEqual([
    'ENV "API_KEY"=',
    'ENV "FROM_RUN_OPTIONS"=',
    'ENV "PATH"="/usr/bin:/bin"',
    'ENV "EMPTY"=""',
    `ENV "ODD"="he said \\"hi\\" to \\$HOME and \\\${USER:-x}, 'quoted', a \\\\ backslash, \`ls\`, 100% and\ta tab"`,
  ]);
  expect(scrubbedEnvChanges([], [])).toEqual([]);
});

test("scrubbedEnvChanges escapes a name too", () => {
  expect(scrubbedEnvChanges([], ["ODD$NAME"])).toEqual(['ENV "ODD\\$NAME"=']);
});

test("scrubbedEnvChanges refuses a value with a newline, naming its variable and never the value", () => {
  const error = (() => {
    try {
      return scrubbedEnvChanges(["MULTI=secret-line-1\nsecret-line-2"], ["MULTI"]);
    } catch (e) {
      return e;
    }
  })();
  expect(error).toBeInstanceOf(DockerContainerError);
  expect((error as Error).message).toBe(`the environment variable "MULTI" can't be written in an ENV instruction: it has a newline`);
});

test("scrubbedEnvChanges sets each kept variable last, over the image's, and doesn't blank it first", () => {
  expect(scrubbedEnvChanges(["PATH=/bin", "NODE_ENV=production"], ["PATH", "NODE_ENV", "SETTING", "SECRET"], { NODE_ENV: "test", SETTING: `${AWKWARD_VALUE}` })).toEqual([
    'ENV "SECRET"=',
    'ENV "PATH"="/bin"',
    'ENV "NODE_ENV"="production"',
    'ENV "NODE_ENV"="test"',
    `ENV "SETTING"="he said \\"hi\\" to \\$HOME and \\\${USER:-x}, 'quoted', a \\\\ backslash, \`ls\`, 100% and\ta tab"`,
  ]);
});

test("runContainer gives setEnv with its values, after the run options, and secretEnv by name; the commit keeps setEnv only", async () => {
  await using docker = await fakeDocker({ images: ["tj-prerun:aaaaaaaa"], env: { "tj-prerun:aaaaaaaa": ["NODE_ENV=production"] } });
  const service = dockerOver({ ...docker.env, TJ_TEST_SECRET: "secret-from-env" });
  const setEnv = { NODE_ENV: "test", ODD: AWKWARD_VALUE };

  await service.run("tj-prerun:aaaaaaaa", "tj-run-1", 'echo "$NODE_ENV $TJ_TEST_SECRET" > /workspace/seen', {
    runOptions: ["--env", "NODE_ENV=from-run-options"],
    setEnv,
    secretEnv: ["TJ_TEST_SECRET"],
  });
  await service.commit("tj-run-1", "tj-postrun:x-1-1", "tj-prerun:aaaaaaaa", setEnv);

  expect(await docker.fileIn("tj-postrun:x-1-1", "/workspace/seen")).toBe("test secret-from-env\n");
  const [run] = (await docker.commands()).filter((command) => command.startsWith("docker run")) as [string];
  expect(run).toContain(` --env NODE_ENV=from-run-options -e NODE_ENV=test -e ODD=${AWKWARD_VALUE} -e TJ_TEST_SECRET --entrypoint sh `);
  expect((await docker.commands()).join("\n")).not.toContain("secret-from-env");
  expect(await docker.envOf("tj-postrun:x-1-1")).toEqual(["NODE_ENV=test", `ODD=${AWKWARD_VALUE}`, "TJ_TEST_SECRET="]);
  await service.removeContainer("tj-run-1");
});

test("runContainer throws a DockerContainerError with the reason when its script fails", async () => {
  await using docker = await fakeDocker({ images: ["tj-prerun:aaaaaaaa"] });
  const service = dockerOver(docker.env);

  const error = await service.run("tj-prerun:aaaaaaaa", "tj-run-1", "echo nope >&2 && exit 4").catch((e: unknown) => e);

  expect(error).toBeInstanceOf(DockerContainerError);
  expect((error as Error).message).toBe("nope");
});

test("runContainer stops waiting for a timed-out container it can't kill, and says it timed out", async () => {
  await using docker = await fakeDocker({ images: ["tj-prerun:aaaaaaaa"], failing: ["tj-run-1"] });
  const service = dockerOver(docker.env);
  const startedAt = Date.now();

  const stop = await service.run("tj-prerun:aaaaaaaa", "tj-run-1", "sleep 60", { timeoutSeconds: 1 });

  expect(stop.outcome).toBe("timedOut");
  // Three tries at `docker kill`, two seconds apart, not the script's minute.
  expect(Date.now() - startedAt).toBeLessThan(20_000);
  expect((await docker.commands()).filter((command) => command === "docker kill tj-run-1")).toHaveLength(3);
  await service.removeContainer("tj-run-1");
}, 30_000);

test("given a start marker, runContainer times the script from when it prints it, not from `docker run`", async () => {
  await using docker = await fakeDocker({ images: ["tj-prerun:aaaaaaaa"], slowStart: { "tj-run-1": 2 } });
  const service = dockerOver(docker.env);

  const stop = await service.run("tj-prerun:aaaaaaaa", "tj-run-1", "echo started && sleep 0.5", { timeoutSeconds: 1, startMarker: "started" });

  expect(stop.outcome).toBe("exited");
  await service.removeContainer("tj-run-1");
}, 30_000);

test("a container whose `docker run` fails before its start marker never started, and says why", async () => {
  await using docker = await fakeDocker();
  const service = dockerOver(docker.env);

  const stop = await service.run("tj-prerun:missing", "tj-run-1", "echo started", { timeoutSeconds: 1, startMarker: "started" });

  expect(stop).toMatchObject({ outcome: "notStarted", reason: "docker: Error response from daemon: No such image: tj-prerun:missing" });
});

test("readContainerFile throws a DockerContainerError when there's no such container", async () => {
  await using docker = await fakeDocker();
  const service = dockerOver(docker.env);

  const error = await service.readFile("tj-run-1", "/thunderjar/run.json").catch((e: unknown) => e);

  expect(error).toBeInstanceOf(DockerContainerError);
  expect((error as Error).message).toBe("Error response from daemon: No such container: tj-run-1");
});

test("checkLogin passes for a registry Docker holds a login for", async () => {
  await using docker = await fakeDocker({ loggedIn: ["ghcr.io"] });
  const service = dockerOver(docker.env);

  await service.checkLogin("ghcr.io");
  expect(await docker.commands()).toEqual(["docker login ghcr.io"]);
});

test("checkLogin throws a DockerLoginError, without prompting, for a registry with no login", async () => {
  await using docker = await fakeDocker();
  const service = dockerOver(docker.env);

  const error = await service.checkLogin("ghcr.io").catch((e: unknown) => e);
  expect(error).toBeInstanceOf(DockerLoginError);
  expect((error as Error).message).toBe("Cannot perform an interactive login from a non TTY device");
});

test("checkLogin throws a DockerUnavailableError when the daemon can't be reached", async () => {
  await using docker = await fakeDocker({ unreachable: true });
  const service = dockerOver(docker.env);

  await expect(service.checkLogin("ghcr.io")).rejects.toBeInstanceOf(DockerUnavailableError);
});

test("pushImage tags the image into the repository, then pushes it", async () => {
  await using docker = await fakeDocker({ loggedIn: ["ghcr.io"], images: ["tj-prerun:aaaaaaaa"] });
  const service = dockerOver(docker.env);

  await service.push("tj-prerun:aaaaaaaa", "ghcr.io/acme/images:prerun-haaaaaaaa");
  expect(await docker.commands()).toEqual([
    "docker tag tj-prerun:aaaaaaaa ghcr.io/acme/images:prerun-haaaaaaaa",
    "docker push --quiet ghcr.io/acme/images:prerun-haaaaaaaa",
  ]);
  expect(await docker.pushed()).toEqual(["ghcr.io/acme/images:prerun-haaaaaaaa"]);
});

test("pushImage throws a DockerPushError with the registry's reason", async () => {
  await using docker = await fakeDocker({ images: ["tj-prerun:aaaaaaaa"] });
  const service = dockerOver(docker.env);

  const error = await service.push("tj-prerun:aaaaaaaa", "ghcr.io/acme/images:prerun-haaaaaaaa").catch((e: unknown) => e);
  expect(error).toBeInstanceOf(DockerPushError);
  expect((error as Error).message).toStartWith("denied: ");
});

test("buildFailureReason adds the end of the failed step's output to Docker's last line", () => {
  const stderr = `#5 [2/7] RUN npm install --global bun@1.3.14
#5 71.42 npm error code EAI_AGAIN
#5 ERROR: process "/bin/sh -c npm install --global bun@1.3.14" did not complete successfully: exit code: 1
------
 > [2/7] RUN npm install --global bun@1.3.14:
71.42 npm error code EAI_AGAIN
71.42 npm error syscall getaddrinfo
71.42 npm error errno EAI_AGAIN
71.42 npm error request to https://registry.npmjs.org/bun failed, reason: getaddrinfo EAI_AGAIN registry.npmjs.org
71.42 npm error A complete log of this run can be found in: /root/.npm/_logs/debug-0.log
71.43 npm error and one more line
------
Dockerfile:2
--------------------
   2 | >>> RUN npm install --global bun@1.3.14
--------------------
ERROR: failed to build: failed to solve: process "/bin/sh -c npm install --global bun@1.3.14" did not complete successfully: exit code: 1
`;
  expect(buildFailureReason(stderr)).toBe(`ERROR: failed to build: failed to solve: process "/bin/sh -c npm install --global bun@1.3.14" did not complete successfully: exit code: 1
  npm error syscall getaddrinfo
  npm error errno EAI_AGAIN
  npm error request to https://registry.npmjs.org/bun failed, reason: getaddrinfo EAI_AGAIN registry.npmjs.org
  npm error A complete log of this run can be found in: /root/.npm/_logs/debug-0.log
  npm error and one more line`);
});

test("buildFailureReason is Docker's last line when no step's output is repeated", () => {
  expect(buildFailureReason("#1 load\nERROR: failed to build: secret id=npm: env NPM_TOKEN is not set\n")).toBe("ERROR: failed to build: secret id=npm: env NPM_TOKEN is not set");
  expect(buildFailureReason("")).toBe("");
});

test("reasonOf is the last line, unless the daemon couldn't be reached: then the line that says so", () => {
  expect(reasonOf("Unable to find image\nError response from daemon: pull access denied\n")).toBe("Error response from daemon: pull access denied");
  const unreachable = `error during connect: Get "http://docker.example.com/v1.56/images/json": command [ssh -T -- tjfly docker system dial-stdio] has exited with exit status 255: stderr=Error: app thunderjar-runtime has no started VMs.
It may be unhealthy or not have been deployed yet.
Try the following command to verify:

fly status
`;
  expect(reasonOf(unreachable)).toBe(
    'error during connect: Get "http://docker.example.com/v1.56/images/json": command [ssh -T -- tjfly docker system dial-stdio] has exited with exit status 255: stderr=Error: app thunderjar-runtime has no started VMs.',
  );
  expect(reasonOf(`error during connect: ${"x".repeat(900)}`)).toHaveLength(400);
});

test("firstFileOf is the contents of the first file in a tar archive, past the headers Docker writes before it", () => {
  const block = (name: string, kind: string, contents: string) => {
    const bytes = new TextEncoder().encode(contents);
    const blocks = new Uint8Array(512 + Math.ceil(bytes.length / 512) * 512);
    blocks.set(new TextEncoder().encode(name), 0);
    blocks.set(new TextEncoder().encode(`${bytes.length.toString(8).padStart(11, "0")}\0`), 124);
    blocks.set(new TextEncoder().encode(kind), 156);
    blocks.set(bytes, 512);
    return blocks;
  };
  const archive = (...entries: Uint8Array[]) => Uint8Array.from([...entries.flatMap((entry) => [...entry]), ...new Uint8Array(1024)]);

  expect(new TextDecoder().decode(firstFileOf(archive(block("PaxHeaders/todo.txt", "x", "30 mtime=1700000000.123456789\n"), block("todo.txt", "0", "buy milk\n"))))).toBe("buy milk\n");
  expect(firstFileOf(archive(block("empty.txt", "0", "")))).toEqual(new Uint8Array());
  expect(firstFileOf(archive(block("notes/", "5", "")))).toBeUndefined();
  expect(firstFileOf(new Uint8Array())).toBeUndefined();
});

test("removeImage removes a tag; one that doesn't exist is absent", async () => {
  await using docker = await fakeDocker({ images: ["tj-prerun:aaaaaaaa"] });
  const service = dockerOver(docker.env);

  expect(await service.removeImage("tj-prerun:aaaaaaaa")).toEqual({ outcome: "deleted" });
  expect(await service.removeImage("tj-prerun:aaaaaaaa")).toEqual({ outcome: "absent" });
  expect(await docker.images()).toEqual([]);
});

test("outputOf returns what the script wrote to stdout, as bytes, with setEnv set, and throws a DockerContainerError with its reason when it fails", async () => {
  // A stand-in for `docker run`: runs its last argument, the script, with this machine's `sh`, and prints its other arguments to stderr.
  const dir = `${TEST_TMP}/thunderjar-output-of-${crypto.randomUUID()}`;
  await Bun.write(`${dir}/docker`, '#!/bin/sh\necho "$@" > "$0.args"\nfor last; do :; done\nexec sh -c "$last"\n');
  await $`chmod +x ${dir}/docker`.quiet();
  const service = dockerOver({}, { command: [`${dir}/docker`], pull: "missing" });

  try {
    expect(await service.outputOf("example-image", "printf 'a\\000b'", { GREETING: "hello" })).toEqual(new Uint8Array([97, 0, 98]));
    expect(await Bun.file(`${dir}/docker.args`).text()).toStartWith("run --rm --pull missing --env GREETING=hello --entrypoint sh example-image -c ");
    const error = await service.outputOf("example-image", "echo first >&2; echo no such thing >&2; exit 3").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DockerContainerError);
    expect((error as Error).message).toBe("no such thing");
  } finally {
    await $`rm -rf ${dir}`.quiet();
  }
});

test("a runtime that pulls missing images says so to `docker run`; the host's never pulls", async () => {
  await using docker = await fakeDocker({ images: ["tj-prerun:aaaaaaaa"] });
  const host = dockerOver(docker.env);

  await host.run("tj-prerun:aaaaaaaa", "tj-run-1", "true");
  await host.pullingMissing().run("tj-prerun:aaaaaaaa", "tj-run-2", "true");

  const runs = (await docker.commands()).filter((command) => command.startsWith("docker run"));
  expect(runs.map((command) => command.split(" ").slice(0, 6).join(" "))).toEqual(["docker run --name tj-run-1 --pull never", "docker run --name tj-run-2 --pull missing"]);
});
