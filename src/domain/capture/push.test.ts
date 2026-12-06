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

import { expect, test } from "bun:test";
import { pushArgs, REFSPECS, sessionPushArgs } from "./push.ts";

test("pushArgs names the refspecs of the stores that have captures, and fetches both", () => {
  expect(REFSPECS).toEqual({
    refs: "refs/thunderjar/capture/*:refs/thunderjar/capture/*",
    branch: "refs/heads/thunderjar/capture/*:refs/heads/thunderjar/capture/*",
  });
  expect(pushArgs({ fetch: false, remote: "origin" }, [])).toBeNull();
  expect(pushArgs({ fetch: false, remote: "origin" }, ["branch"])).toEqual(["push", "--no-verify", "origin", REFSPECS.branch]);
  expect(pushArgs({ fetch: false, remote: "o" }, ["refs", "branch"])).toEqual(["push", "--no-verify", "o", REFSPECS.refs, REFSPECS.branch]);
  expect(pushArgs({ fetch: true, remote: "o" }, [])).toEqual(["fetch", "o", REFSPECS.refs, REFSPECS.branch]);
});

test("sessionPushArgs pushes one session's branch", () => {
  const spec = "refs/heads/thunderjar/capture/abc:refs/heads/thunderjar/capture/abc";
  expect(sessionPushArgs("origin", "branch", "abc")).toEqual(["push", "--no-verify", "origin", spec]);
});

test("sessionPushArgs pushes one session's refs", () => {
  const spec = "refs/thunderjar/capture/abc/*:refs/thunderjar/capture/abc/*";
  expect(sessionPushArgs("up", "refs", "abc")).toEqual(["push", "--no-verify", "up", spec]);
});
