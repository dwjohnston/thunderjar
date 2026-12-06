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
import { ConfigError } from "../domain/config/problems.ts";
import { FakeDisplayer } from "../services/Displayer/FakeDisplayer.ts";
import { FakeIo } from "../services/Io/FakeIo.ts";
import { reportingConfigErrors } from "./configErrors.ts";

describe(reportingConfigErrors, () => {
  const setup = () => ({ displayer: new FakeDisplayer(), io: new FakeIo() });

  test("a ConfigError is printed, a line for each problem, and the exit code is 1", async () => {
    const services = setup();

    await reportingConfigErrors(services, async () => {
      throw new ConfigError("no such test case", "no such task");
    })();

    expect(services.displayer.errors).toEqual(["no such test case", "no such task"]);
    expect(services.io.exitCode).toBe(1);
  });

  test("any other error is thrown on", async () => {
    const services = setup();
    const action = reportingConfigErrors(services, async () => {
      throw new Error("a bug");
    });

    expect(action()).rejects.toThrow("a bug");
    expect(services.displayer.errors).toEqual([]);
  });

  test("an action that succeeds is given its arguments, and nothing is printed", async () => {
    const services = setup();
    const seen: string[] = [];

    await reportingConfigErrors(services, async (name: string) => void seen.push(name))("milk");

    expect(seen).toEqual(["milk"]);
    expect(services.io.exitCode).toBeUndefined();
  });
});
