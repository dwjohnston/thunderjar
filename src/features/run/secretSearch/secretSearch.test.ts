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

// Searching a postrun image's files for a run's secret values, on a fake Docker: the search
// script isn't run, so a test scripts what its container leaves. Every value here is made up.
import { describe, expect, test } from "bun:test";
import { FakeClock } from "../../../services/Clock/FakeClock.ts";
import { DockerContainerError } from "../../../services/Docker/dockerCli.ts";
import type { RunContainerOptions } from "../../../services/Docker/Docker.ts";
import { FakeDockerService } from "../../../services/Docker/FakeDockerService.ts";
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
  /** What a search over `runtimeDocker` takes, with `variables` Thunderjar's own environment. */
  const depsOver = (runtimeDocker: FakeDockerService, variables: Record<string, string>) => ({ runtimeDocker, env: { cwd: "/", variables }, clock: new FakeClock() });

  test("finds each value by name, says nothing of one not found, and removes its container; no value is in a command", async () => {
    let given: { script: string; options: RunContainerOptions } | undefined;
    const docker = new FakeDockerService(new FakeClock()).onRun("-secrets", ({ script, options }) => {
      given = { script, options };
      return { files: { "/thunderjar/secret-search.tsv": "TJ_TEST_SECRET_A\t/workspace/.env\nTJ_TEST_SECRET_A\t/thunderjar/session.jsonl\ncomplete\n" } };
    });
    const deps = depsOver(docker, { TJ_TEST_SECRET_A: A, TJ_TEST_SECRET_B: B, TJ_TEST_SECRET_SHORT: "short" });

    const search = await searchForSecrets(deps, "tj-postrun:secrets", "tj-run-1-secrets", names);

    expect(search).toEqual({ found: [{ name: "TJ_TEST_SECRET_A", files: 2, paths: ["/thunderjar/session.jsonl", "/workspace/.env"] }] });
    expect(docker.calls).toEqual(["run tj-postrun:secrets tj-run-1-secrets", "readFile tj-run-1-secrets /thunderjar/secret-search.tsv", "removeContainer tj-run-1-secrets"]);
    // The values worth searching for are passed by name, to a container run as root with no network.
    expect(given?.options).toMatchObject({ env: ["TJ_TEST_SECRET_A", "TJ_TEST_SECRET_B"], runOptions: ["--user", "0", "--network", "none"] });
    expect(given?.script).toContain('-e "$TJ_TEST_SECRET_A" -e "$TJ_TEST_SECRET_B"');
    for (const value of [A, B]) expect(given?.script).not.toContain(value);
  });

  test("with no value worth searching for, runs nothing", async () => {
    const docker = new FakeDockerService(new FakeClock());

    expect(await searchForSecrets(depsOver(docker, { TJ_TEST_SECRET_SHORT: "short" }), "tj-postrun:secrets", "tj-run-1-secrets", names)).toBeUndefined();
    expect(docker.calls).toEqual([]);
  });

  test("a search that fails is `failed`, with Docker's reason, never thrown", async () => {
    const docker = new FakeDockerService(new FakeClock()).failNext("run", new DockerContainerError("No such image: tj-postrun:missing"));

    expect(await searchForSecrets(depsOver(docker, { TJ_TEST_SECRET_A: A }), "tj-postrun:missing", "tj-run-1-secrets", names)).toEqual({ failed: "No such image: tj-postrun:missing" });
    expect(docker.calls.at(-1)).toBe("removeContainer tj-run-1-secrets");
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
