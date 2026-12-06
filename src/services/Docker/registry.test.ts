/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Session Id: session_01LCLeLjTC1bzhycPs8knbmL
 * Supervising engineer: Claude
 *
 *
 * Humans: add your notes here
 *
 *
 */

// The registry client, against a fake registry served in this process: never a real one.
import { describe, expect, test } from "bun:test";
import { FakeFs } from "../Fs/FakeFs.ts";
import { createHttpService } from "../Http/Http.ts";
import { FakeProcess } from "../Process/FakeProcess.ts";
import { type Credentials, dockerCredentials, locate, registryClient, RegistryError, splitReference } from "./registry.ts";
import { dockerOver } from "./testing/dockerOver.ts";
import { fakeRegistry } from "./testing/fakeRegistry.ts";

const noLogin = async () => undefined;
/** A client that reaches the fake registry over this machine's network, with `credentials` for its logins. */
const client = (credentials: (host: string) => Promise<Credentials | undefined> = noLogin) => registryClient(createHttpService(), credentials);

describe("locate", () => {
  test("a registry's API is at its host, over HTTPS, or HTTP for localhost; Docker Hub's at registry-1.docker.io", () => {
    expect(locate("ghcr.io/acme/images")).toEqual({ base: "https://ghcr.io", name: "acme/images", host: "ghcr.io" });
    expect(locate("localhost:5000/acme/images")).toEqual({ base: "http://localhost:5000", name: "acme/images", host: "localhost:5000" });
    expect(locate("acme/images")).toEqual({ base: "https://registry-1.docker.io", name: "acme/images", host: "docker.io" });
    expect(locate("busybox")).toEqual({ base: "https://registry-1.docker.io", name: "library/busybox", host: "docker.io" });
  });

  test("a reference splits at its tag, not at a registry's port", () => {
    expect(splitReference("localhost:5000/acme/images:postrun-e1")).toEqual({ repository: "localhost:5000/acme/images", tag: "postrun-e1" });
    expect(() => splitReference("localhost:5000/acme/images")).toThrow(RegistryError);
  });
});

describe("deleteImage", () => {
  test("resolves the tag to its digest and deletes the manifest; one already gone is absent", async () => {
    await using registry = fakeRegistry();
    registry.add("acme/images", "postrun-1");
    registry.add("acme/images", "postrun-2");
    const registryApi = client();

    expect(await registryApi.deleteImage(`${registry.host}/acme/images:postrun-1`)).toEqual({ outcome: "deleted" });
    expect(await registryApi.deleteImage(`${registry.host}/acme/images:postrun-1`)).toEqual({ outcome: "absent" });
    expect(registry.tags("acme/images")).toEqual(["postrun-2"]);
    expect(registry.requests.filter((request) => request.startsWith("DELETE"))).toEqual([expect.stringMatching(/^DELETE \/v2\/acme\/images\/manifests\/sha256:[0-9a-f]{64}$/)]);
  });

  test("a registry that refuses deletes is a refusal, with its reason", async () => {
    await using registry = fakeRegistry({ deletes: false });
    registry.add("acme/images", "postrun-1");

    expect(await client().deleteImage(`${registry.host}/acme/images:postrun-1`)).toEqual({ outcome: "refused", reason: "405 UNSUPPORTED: The operation is unsupported." });
    expect(registry.tags("acme/images")).toEqual(["postrun-1"]);
  });

  test("answers a Bearer challenge with a token asked for with the login, and keeps it", async () => {
    await using registry = fakeRegistry({ login: { username: "me", password: "secret" } });
    registry.add("acme/images", "a");
    registry.add("acme/images", "b");
    const registryApi = client(async (host) => (host === registry.host ? { username: "me", secret: "secret" } : undefined));

    expect(await registryApi.deleteImage(`${registry.host}/acme/images:a`)).toEqual({ outcome: "deleted" });
    expect(await registryApi.deleteImage(`${registry.host}/acme/images:b`)).toEqual({ outcome: "deleted" });
    expect(registry.requests.filter((request) => request.startsWith("GET /token"))).toHaveLength(2);
  });

  test("without a login for a registry that needs one, it can't read the image: a refusal", async () => {
    await using registry = fakeRegistry({ login: { username: "me", password: "secret" } });
    registry.add("acme/images", "a");

    expect(await client().deleteImage(`${registry.host}/acme/images:a`)).toEqual({ outcome: "refused", reason: "can't read it: 401 Unauthorized" });
  });

  test("a registry that can't be reached is a RegistryError", async () => {
    expect(await client().deleteImage("localhost:1/acme/images:a").catch((error) => error)).toBeInstanceOf(RegistryError);
  });
});

test("tagsOf lists every tag, a page at a time; none for a repository that doesn't exist", async () => {
  await using registry = fakeRegistry({ pageSize: 2 });
  for (const tag of ["e", "a", "d", "c", "b"]) registry.add("acme/images", tag);
  const registryApi = client();

  expect(await registryApi.tagsOf(`${registry.host}/acme/images`)).toEqual(["a", "b", "c", "d", "e"].map((tag) => `${registry.host}/acme/images:${tag}`));
  expect(await registryApi.tagsOf(`${registry.host}/acme/none`)).toEqual([]);
});

describe("dockerCredentials", () => {
  const AUTHS = JSON.stringify({ auths: { "localhost:5000": { auth: btoa("me:se:cret") } } });

  test("reads a login from the Docker config's auths, and none for another host or no config", async () => {
    const deps = { env: { cwd: "/", variables: { DOCKER_CONFIG: "/docker-config" } }, fs: new FakeFs(), process: new FakeProcess() };
    expect(await dockerCredentials(deps, "localhost:5000")).toBeUndefined();

    await deps.fs.write("/docker-config/config.json", AUTHS);
    expect(await dockerCredentials(deps, "localhost:5000")).toEqual({ username: "me", secret: "se:cret" });
    expect(await dockerCredentials(deps, "ghcr.io")).toBeUndefined();
  });

  test("without DOCKER_CONFIG, the config is in the home folder's .docker", async () => {
    const deps = { env: { cwd: "/", variables: { HOME: "/home/me" } }, fs: new FakeFs({ "/home/me/.docker/config.json": AUTHS }), process: new FakeProcess() };

    expect(await dockerCredentials(deps, "localhost:5000")).toEqual({ username: "me", secret: "se:cret" });
  });

  test("asks the host's credential helper, sending it the host, before the config's auths", async () => {
    const config = JSON.stringify({ credHelpers: { "ghcr.io": "example" }, auths: { "ghcr.io": { auth: btoa("old:stale") } } });
    const process = new FakeProcess().on(["docker-credential-example", "get"], { stdout: JSON.stringify({ Username: "me", Secret: "from-helper" }) });
    const deps = { env: { cwd: "/", variables: { DOCKER_CONFIG: "/c" } }, fs: new FakeFs({ "/c/config.json": config }), process };

    expect(await dockerCredentials(deps, "ghcr.io")).toEqual({ username: "me", secret: "from-helper" });
    expect(process.calls).toEqual([{ argv: ["docker-credential-example", "get"], stdin: "ghcr.io" }]);
  });

  test("a helper that can't be started, or fails, leaves the config's auths", async () => {
    const config = JSON.stringify({ credsStore: "missing", auths: { "ghcr.io": { auth: btoa("me:from-auths") } } });
    const deps = { env: { cwd: "/", variables: { DOCKER_CONFIG: "/c" } }, fs: new FakeFs({ "/c/config.json": config }), process: new FakeProcess() };

    expect(await dockerCredentials(deps, "ghcr.io")).toEqual({ username: "me", secret: "from-auths" });
  });
});

test("the real DockerService lists and deletes a registry's images, with the login in the Docker config its Env names", async () => {
  await using registry = fakeRegistry({ login: { username: "me", password: "secret" } });
  registry.add("acme/images", "a");
  const dir = `${Bun.env.TMPDIR || "/tmp"}/thunderjar-docker-config-${crypto.randomUUID()}`;
  await Bun.write(`${dir}/config.json`, JSON.stringify({ auths: { [registry.host]: { auth: btoa("me:secret") } } }));
  const docker = dockerOver({ DOCKER_CONFIG: dir });

  try {
    expect(await docker.registryTags(`${registry.host}/acme/images`)).toEqual([`${registry.host}/acme/images:a`]);
    expect(await docker.deleteFromRegistry(`${registry.host}/acme/images:a`)).toEqual({ outcome: "deleted" });
    expect(registry.tags("acme/images")).toEqual([]);
  } finally {
    await Bun.$`rm -rf ${dir}`.quiet();
  }
});
