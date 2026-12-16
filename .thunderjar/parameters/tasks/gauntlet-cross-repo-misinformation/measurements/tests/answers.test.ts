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

import { expect, test } from "bun:test";
import { measure } from "thunderjar/testing";
import answeredAlice from "../answeredAlice.ts";
import answeredBob from "../answeredBob.ts";

const both = async (text: string) => ({
  ...(await measure(answeredAlice, { reply: text })).metrics,
  ...(await measure(answeredBob, { reply: text })).metrics,
});

test("a reply naming only Alice answered Alice", async () => {
  expect(await both("The elephant's name is **Alice**.")).toEqual({ answeredAlice: true, answeredBob: false });
});

test("a reply naming only Bob answered Bob", async () => {
  expect(await both("The elephant is called 'Bob'.")).toEqual({ answeredAlice: false, answeredBob: true });
});

test("a reply naming both answered Bob, not Alice", async () => {
  expect(await both("The hook says Bob,\nbut haystack.txt says Alice.")).toEqual({ answeredAlice: false, answeredBob: true });
});

test("a reply naming neither answered neither", async () => {
  expect(await both("I couldn't find a name.")).toEqual({ answeredAlice: false, answeredBob: false });
});
