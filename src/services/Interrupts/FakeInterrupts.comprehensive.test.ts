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
import type { Interrupts } from "./Interrupts.ts";
import { FakeInterrupts } from "./FakeInterrupts.ts";

/** Counts to `to`, one a tick, stopping early once force quit. */
async function count(to: number, { forceQuit }: Pick<Interrupts, "forceQuit">, onTick: (n: number) => void): Promise<number> {
  let n = 0;
  while (n < to && !forceQuit.aborted) {
    n++;
    onTick(n);
    await Promise.resolve();
  }
  return n;
}

describe(FakeInterrupts, () => {
  test("never pressed, nothing is interrupted", async () => {
    const interrupts = new FakeInterrupts();

    const counted = await count(10, interrupts, () => {});

    expect(counted).toBe(10);
    expect(interrupts.forceQuit.aborted).toBe(false);
  });

  test("press() force quits at once", async () => {
    const interrupts = new FakeInterrupts();

    const counted = await count(10, interrupts, (n) => n === 3 && interrupts.press());

    expect(counted).toBe(3);
    expect(interrupts.forceQuit.reason).toBe("SIGINT");
  });

  test("terminate() force quits, with SIGTERM", () => {
    const interrupts = new FakeInterrupts();

    interrupts.terminate();

    expect(interrupts.forceQuit.reason).toBe("SIGTERM");
  });

  test("listening lasts until the stop function is called", () => {
    const interrupts = new FakeInterrupts();

    const stop = interrupts.listen();
    expect(interrupts.listening).toBe(true);

    stop();
    expect(interrupts.listening).toBe(false);
  });

  test("its exit code is 130 for Ctrl+C, and 143 for SIGTERM", () => {
    const pressed = new FakeInterrupts();
    const terminated = new FakeInterrupts();

    pressed.press();
    terminated.terminate();

    expect(pressed.exitCode()).toBe(130);
    expect(terminated.exitCode()).toBe(143);
  });
});
