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
import { DockerContainerError, DockerPullError, DockerPushError } from "../../../services/Docker/dockerCli.ts";
import { RunDataStoreError } from "../../../services/RunDataStore/RunDataStore.ts";
import { RuntimeHookError } from "../runtimeHooks/runtimeHooks.ts";
import { describeFailure } from "./runFailure.ts";

describe(describeFailure, () => {
  test("a run data store that failed once the execution started says the execution stopped, with its path relative to the folder", () => {
    const error = new RunDataStoreError("/home/eli/notes/data/runs.sqlite", "disk full");

    expect(describeFailure(error, "/home/eli/notes")).toBe(
      "Can't use the run data store, data/runs.sqlite, so the execution stopped: disk full\nCheck it can be reached from here, or pass --data-dir to record in a local SQLite file instead.",
    );
    expect(describeFailure(error, "/home/eli/notes", false)).toContain("so nothing was run: disk full");
  });

  test("a pull the runtime couldn't make names the image, and what to check", () => {
    expect(describeFailure(new DockerPullError("denied", "ghcr.io/eli/images:abc"), "/")).toBe(
      "The runtime couldn't pull ghcr.io/eli/images:abc: denied\nMake sure it can reach the image store's registry and is logged in to it. `thunderjar doctor` checks this.",
    );
  });

  test("a push that failed names where it was pushing to", () => {
    expect(describeFailure(new DockerPushError("denied", "ghcr.io/eli/images:abc"), "/")).toContain("ghcr.io/eli/images:abc");
  });

  test("a runtime hook that failed is named", () => {
    expect(describeFailure(new RuntimeHookError("no machines left", "beforeExecution"), "/")).toBe("The runtime's beforeExecution failed: no machines left");
  });

  test("Docker failing under a container says so", () => {
    expect(describeFailure(new DockerContainerError("no such container"), "/")).toBe("Docker failed: no such container");
  });

  test("an error it doesn't know has no description", () => {
    expect(describeFailure(new TypeError("undefined is not a function"), "/")).toBeUndefined();
  });
});
