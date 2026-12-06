/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Model: claude-opus-5-5
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

import { describe, expect, test } from "bun:test";
import { FakeClock } from "../Clock/FakeClock.ts";
import { FakeDockerService } from "./FakeDockerService.ts";

describe(FakeDockerService, () => {
  test("a build adds the image, and a push puts it in the registry the host sees too", async () => {
    const registry = new Set<string>();
    const host = new FakeDockerService(new FakeClock(), registry);
    const runtime = new FakeDockerService(new FakeClock(), registry);

    await runtime.build("/context", "thunderjar-prerun:abc");
    await runtime.push("thunderjar-prerun:abc", "ghcr.io/acme/images:prerun-habc");

    expect(await runtime.imagesIn("thunderjar-prerun")).toEqual(new Set(["thunderjar-prerun:abc"]));
    expect(await host.inRegistry("ghcr.io/acme/images:prerun-habc")).toBe(true);
    expect(await host.imagesIn("thunderjar-prerun")).toEqual(new Set());
    expect(runtime.calls).toEqual(["build thunderjar-prerun:abc", "push thunderjar-prerun:abc ghcr.io/acme/images:prerun-habc", "imagesIn thunderjar-prerun"]);
  });

  test("a container run exits at once by default, leaving how it ran", async () => {
    const docker = new FakeDockerService(new FakeClock());

    expect(await docker.run("image", "container-1", "script")).toEqual({ outcome: "exited" });
    expect(JSON.parse((await docker.readFile("container-1", "/thunderjar/run.json")) as string)).toMatchObject({ exitCode: 0 });
  });

  test("a scripted run stops as its script says, and leaves the files it gives", async () => {
    const docker = new FakeDockerService(new FakeClock()).onRun("-1", () => ({ stop: { outcome: "timedOut", killedAt: 5 }, files: { "/a": "left" } }));

    expect(await docker.run("image", "container-1", "script")).toEqual({ outcome: "timedOut", killedAt: 5 });
    expect(await docker.readFile("container-1", "/a")).toBe("left");
    expect(await docker.readFile("container-1", "/b")).toBeUndefined();
  });

  test("failNext makes the next call of a method throw, once", async () => {
    const docker = new FakeDockerService(new FakeClock()).failNext("commit", new Error("no space"));

    expect(docker.commit("container", "image")).rejects.toThrow("no space");
    await docker.commit("container", "image");
    expect(docker.images.has("image")).toBe(true);
  });

  test("removing an image, or deleting one from the registry, says whether it was there", async () => {
    const docker = new FakeDockerService(new FakeClock(), new Set(["ghcr.io/acme/images:a", "ghcr.io/acme/images:b", "ghcr.io/acme/other:c"]));
    docker.images.add("example:1");

    expect(await docker.removeImage("example:1")).toEqual({ outcome: "deleted" });
    expect(await docker.removeImage("example:1")).toEqual({ outcome: "absent" });
    expect(await docker.registryTags("ghcr.io/acme/images")).toEqual(["ghcr.io/acme/images:a", "ghcr.io/acme/images:b"]);
    expect(await docker.deleteFromRegistry("ghcr.io/acme/images:a")).toEqual({ outcome: "deleted" });
    expect(await docker.deleteFromRegistry("ghcr.io/acme/images:a")).toEqual({ outcome: "absent" });
    expect(docker.registry.has("ghcr.io/acme/images:a")).toBe(false);
  });

  test("answerNext gives the next call of a method its answer, once", async () => {
    const docker = new FakeDockerService(new FakeClock())
      .answerNext("deleteFromRegistry", { outcome: "refused", reason: "405 UNSUPPORTED" })
      .answerNext("outputOf", new TextEncoder().encode("hello"))
      .answerNext("attach", 3);

    expect(await docker.deleteFromRegistry("ghcr.io/acme/images:a")).toEqual({ outcome: "refused", reason: "405 UNSUPPORTED" });
    expect(await docker.deleteFromRegistry("ghcr.io/acme/images:a")).toEqual({ outcome: "absent" });
    expect(new TextDecoder().decode(await docker.outputOf("image", "script"))).toBe("hello");
    expect(await docker.outputOf("image", "script")).toEqual(new Uint8Array());
    expect(await docker.attach("image", "sh")).toBe(3);
    expect(await docker.attach("image", "sh")).toBe(0);
  });

  test("a shell session answers each command from the first script that gives a result, and exits 0 otherwise", async () => {
    const docker = new FakeDockerService(new FakeClock())
      .onShell(({ command }) => (command === "cat todo.txt" ? { stdout: "buy milk\n" } : undefined))
      .onShell(({ command, stdin }) => (command.startsWith("wc") ? { stdout: String(stdin.length) } : undefined))
      .onShell(({ command }) => (command === "false" ? { exitCode: 1, stderr: "no" } : undefined));
    docker.shellWorkdir = "/home/example";

    const session = await docker.openShellSession("image", "container-1", ["API_KEY"]);

    expect(session.workdir).toBe("/home/example");
    expect(await session.run("cat todo.txt")).toEqual({ stdout: "buy milk\n", stderr: "", exitCode: 0 });
    expect(await session.run("wc -c", "12345")).toEqual({ stdout: "5", stderr: "", exitCode: 0 });
    expect(await session.run("false")).toEqual({ stdout: "", stderr: "no", exitCode: 1 });
    expect(await session.run("true")).toEqual({ stdout: "", stderr: "", exitCode: 0 });
    await session.close();
    expect(session.run("true")).rejects.toThrow("the shell session in container-1 has ended");
    expect({ env: docker.shellEnv.get("container-1"), closed: docker.closedSessions }).toEqual({ env: ["API_KEY"], closed: ["container-1"] });
  });

  test("pullingMissing is the same daemon", () => {
    const docker = new FakeDockerService(new FakeClock());

    expect(docker.pullingMissing()).toBe(docker);
    expect(docker.calls).toEqual(["pullingMissing"]);
  });
});
