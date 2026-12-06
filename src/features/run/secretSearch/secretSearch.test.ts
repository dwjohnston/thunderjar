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

// Searching a postrun image's files for a run's secret values. The search script really runs: the
// real DockerService runs the fake Docker in place of `docker`. Every value here is made up.
import { $ } from "bun";
import { describe, expect, test } from "bun:test";
import { FakeClock } from "../../../services/Clock/FakeClock.ts";
import { FakeDockerService } from "../../../services/Docker/FakeDockerService.ts";
import { dockerOver, TEST_TMP } from "../../../services/Docker/testing/dockerOver.ts";
import { type FakeDocker, fakeDocker } from "../../../services/Docker/testing/fakeDocker.ts";
import { MIN_SECRET_LENGTH, parseSecretSearch, SECRET_PATHS_KEPT, searchableSecrets, searchForSecrets } from "./secretSearch.ts";

const A = "made-up-secret-value-a";
const B = "made-up-secret-value-b";

describe("searchableSecrets", () => {
  test("keeps each name once whose value is long enough and on one line, in order", () => {
    const env = { LONG: "x".repeat(MIN_SECRET_LENGTH), SHORT: "x".repeat(MIN_SECRET_LENGTH - 1), EMPTY: "", MULTI: `${"x".repeat(20)}\n${"y".repeat(20)}`, OTHER: A };
    expect(searchableSecrets(["OTHER", "LONG", "SHORT", "EMPTY", "UNSET", "MULTI", "LONG", "not-a-name"], { ...env, "not-a-name": A })).toEqual(["OTHER", "LONG"]);
  });
});

describe("parseSecretSearch", () => {
  test("groups the paths by name, in the order searched, sorted, and keeps the first SECRET_PATHS_KEPT with the count of all", () => {
    const many = Array.from({ length: SECRET_PATHS_KEPT + 5 }, (_, i) => `/tmp/log-${String(i).padStart(2, "0")}`);
    const text = [...many.map((path) => `B\t${path}`), "A\t/workspace/b", "A\t/workspace/a", "complete", ""].join("\n");

    expect(parseSecretSearch(text, ["A", "B", "C"])).toEqual([
      { name: "A", files: 2, paths: ["/workspace/a", "/workspace/b"] },
      { name: "B", files: SECRET_PATHS_KEPT + 5, paths: many.slice(0, SECRET_PATHS_KEPT) },
    ]);
  });

  test("nothing found is an empty list; no file, or one without its last line, is why it failed", () => {
    expect(parseSecretSearch("complete\n", ["A"])).toEqual([]);
    expect(parseSecretSearch(undefined, ["A"])).toBe("the search left no results");
    expect(parseSecretSearch("A\t/workspace/a\n", ["A"])).toBe("the search didn't finish");
  });
});

describe("searchForSecrets", () => {
  const names = ["TJ_TEST_SECRET_A", "TJ_TEST_SECRET_B", "TJ_TEST_SECRET_SHORT"];
  /** What a search over `docker` takes, with `variables` Thunderjar's own environment. */
  const depsOver = (docker: FakeDocker, variables: Record<string, string>) => ({
    runtimeDocker: dockerOver({ ...docker.env, ...variables }),
    env: { cwd: "/", variables },
    clock: new FakeClock(),
  });

  /** An image whose files are `files`, by path under /workspace or /thunderjar, built by the fake `docker`. */
  async function imageWith(docker: FakeDocker, files: Record<string, string>): Promise<string> {
    const context = `${TEST_TMP}/thunderjar-secret-search-${crypto.randomUUID()}`;
    const dockerfile = ["FROM scratch", ...Object.entries(files).flatMap(([path, text]) => [`COPY <<'EOF' ${path}`, text, "EOF"])].join("\n");
    await Bun.write(`${context}/Dockerfile`, `${dockerfile}\n`);
    await $`${docker.env.THUNDERJAR_DOCKER as string} build -t tj-postrun:secrets ${context}`.env({ ...Bun.env, ...docker.env }).quiet();
    await $`rm -rf ${context}`.quiet();
    return "tj-postrun:secrets";
  }

  test("finds each value by name, says nothing of one not found, and removes its container; no value is in a command", async () => {
    await using docker = await fakeDocker();
    const deps = depsOver(docker, { TJ_TEST_SECRET_A: A, TJ_TEST_SECRET_B: B, TJ_TEST_SECRET_SHORT: "short" });
    const image = await imageWith(docker, { "/workspace/.env": `KEY=${A}`, "/workspace/notes.md": "nothing here", "/thunderjar/session.jsonl": `{"key":"${A}"}` });

    const search = await searchForSecrets(deps, image, "tj-run-1-secrets", names);

    expect(search).toEqual({ found: [{ name: "TJ_TEST_SECRET_A", files: 2, paths: ["/thunderjar/session.jsonl", "/workspace/.env"] }] });
    expect(await docker.containers()).toEqual([]);
    const commands = await docker.commands();
    expect(commands.find((command) => command.startsWith("docker run "))).toContain(
      " -e TJ_TEST_SECRET_A -e TJ_TEST_SECRET_B --user 0 --network none --entrypoint sh tj-postrun:secrets -c ",
    );
    for (const value of [A, B]) expect(commands.filter((command) => command.includes(value))).toEqual([]);
  });

  test("with no value worth searching for, runs nothing", async () => {
    await using docker = await fakeDocker();

    expect(await searchForSecrets(depsOver(docker, { TJ_TEST_SECRET_SHORT: "short" }), "tj-postrun:secrets", "tj-run-1-secrets", names)).toBeUndefined();
    expect(await docker.commands()).toEqual([]);
  });

  test("a search that fails is `failed`, with Docker's reason, never thrown", async () => {
    await using docker = await fakeDocker();

    expect(await searchForSecrets(depsOver(docker, { TJ_TEST_SECRET_A: A }), "tj-postrun:missing", "tj-run-1-secrets", names)).toEqual({
      failed: "docker: Error response from daemon: No such image: tj-postrun:missing",
    });
    expect(await docker.containers()).toEqual([]);
  });

  test("a search that takes longer than its timeout, from the variables, is `failed`, and its container removed", async () => {
    const clock = new FakeClock();
    const runtimeDocker = new FakeDockerService(clock).onRun("-secrets", () => ({ stop: { outcome: "timedOut", killedAt: 5_000 } }));
    const env = { cwd: "/", variables: { API_KEY: A, THUNDERJAR_SECRET_SEARCH_TIMEOUT_SECONDS: "5" } };

    expect(await searchForSecrets({ runtimeDocker, env, clock }, "example-postrun:1", "example-1-secrets", ["API_KEY"])).toEqual({ failed: "it took longer than 5s" });
    expect(runtimeDocker.calls).toEqual(["run example-postrun:1 example-1-secrets", "removeContainer example-1-secrets"]);
  });

  test("what the search container left is read, and a search that left nothing is `failed`", async () => {
    const clock = new FakeClock();
    const env = { cwd: "/", variables: { API_KEY: A } };
    const found = new FakeDockerService(clock).onRun("-secrets", () => ({ files: { "/thunderjar/secret-search.tsv": "API_KEY\t/workspace/.env\ncomplete\n" } }));
    const nothing = new FakeDockerService(clock).onRun("-secrets", () => ({ files: {} }));

    expect(await searchForSecrets({ runtimeDocker: found, env, clock }, "example-postrun:1", "example-1-secrets", ["API_KEY"])).toEqual({
      found: [{ name: "API_KEY", files: 1, paths: ["/workspace/.env"] }],
    });
    expect(await searchForSecrets({ runtimeDocker: nothing, env, clock }, "example-postrun:1", "example-1-secrets", ["API_KEY"])).toEqual({ failed: "the search left no results" });
  });
});
