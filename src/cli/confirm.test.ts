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
import { FakeDisplayer } from "../services/Displayer/FakeDisplayer.ts";
import { FakeIo } from "../services/Io/FakeIo.ts";
import { confirm } from "./confirm.ts";

describe(confirm, () => {
  const ask = async (typed: string | null) => {
    const services = { displayer: new FakeDisplayer(), io: new FakeIo() };
    const answer = confirm(services, "Delete 3 images?");
    if (typed === null) services.io.stdin.end();
    else services.io.stdin.type(typed);
    return { answer: await answer, asked: services.displayer.written };
  };

  test("asks the question, and y or yes is a yes", async () => {
    expect(await ask("y\n")).toEqual({ answer: true, asked: "Delete 3 images? [y/N] " });
    expect((await ask("  YES \n")).answer).toBe(true);
  });

  test("anything else is a no, and so is no answer at all", async () => {
    expect((await ask("n\n")).answer).toBe(false);
    expect((await ask("\n")).answer).toBe(false);
    expect((await ask(null)).answer).toBe(false);
  });
});
