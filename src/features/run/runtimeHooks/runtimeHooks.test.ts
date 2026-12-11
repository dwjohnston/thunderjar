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
import { FakeProcess } from "../../../services/Process/FakeProcess.ts";
import { RuntimeHookError, runRuntimeHook } from "./runtimeHooks.ts";

const FACTS = { executionId: "01example", concurrency: 4, containers: 12 };
const COMMAND = ["./start-runtime.sh", "--big"];

describe("runRuntimeHook", () => {
  test("runs the command with the execution's facts as variables", async () => {
    const process = new FakeProcess().on(COMMAND, {});

    await runRuntimeHook({ process }, "beforeExecution", COMMAND, FACTS);

    expect(process.calls).toEqual([{ argv: COMMAND, env: { THUNDERJAR_EXECUTION_ID: "01example", THUNDERJAR_CONCURRENCY: "4", THUNDERJAR_CONTAINERS: "12" } }]);
  });

  test("a command that exits non-zero is a RuntimeHookError, with the last line it wrote to stderr, or else its exit code", async () => {
    const failing = new FakeProcess().on(COMMAND, { exitCode: 2, stderr: "starting…\nno machines left\n" });
    const silent = new FakeProcess().on(COMMAND, { exitCode: 2 });

    const error = await runRuntimeHook({ process: failing }, "afterExecution", COMMAND, FACTS).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(RuntimeHookError);
    expect(error).toMatchObject({ message: "no machines left", hook: "afterExecution" });
    expect(runRuntimeHook({ process: silent }, "afterExecution", COMMAND, FACTS)).rejects.toThrow("`./start-runtime.sh --big` exited 2");
  });

  test("a command that can't be started is a RuntimeHookError too", async () => {
    const process = new FakeProcess().on(COMMAND, () => {
      throw new Error("no such file: ./start-runtime.sh");
    });

    const error = await runRuntimeHook({ process }, "beforeExecution", COMMAND, FACTS).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(RuntimeHookError);
    expect(error).toMatchObject({ message: "no such file: ./start-runtime.sh", hook: "beforeExecution" });
  });
});
