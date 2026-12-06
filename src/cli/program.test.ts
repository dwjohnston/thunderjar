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
import { FakeClock } from "../services/Clock/FakeClock.ts";
import { FakeDisplayer } from "../services/Displayer/FakeDisplayer.ts";
import { FakeEnv } from "../services/Env/FakeEnv.ts";
import { FakeFs } from "../services/Fs/FakeFs.ts";
import { createProgram, logFile } from "./program.ts";
import type { Services } from "./services.ts";

describe(logFile, () => {
  const clock = new FakeClock(Date.parse("2026-11-11T06:07:11.679Z"));

  test("--log-file is resolved against the folder the command runs in", async () => {
    const deps = { env: FakeEnv({ cwd: "/work/app" }), clock, fs: new FakeFs() };

    expect(await logFile(deps, { logFile: "../out/my.log" }, "run")).toBe("/work/out/my.log");
  });

  test("without it: a new file in the project's logs folder, named for when it started and the command", async () => {
    const deps = { env: FakeEnv({ cwd: "/work/app/src" }), clock, fs: new FakeFs({ "/work/app/.thunderjar/thunderjar.config.ts": "" }) };

    expect(await logFile(deps, {}, "run")).toBe("/work/app/.thunderjar/logs/2026-11-11T06-07-11.679Z-run.log");
  });

  test("outside a project, there's no log file", async () => {
    const deps = { env: FakeEnv({ cwd: "/elsewhere" }), clock, fs: new FakeFs() };

    expect(await logFile(deps, {}, "init")).toBeUndefined();
  });
});

describe(createProgram, () => {
  /** The program with one more command, `greet`, that prints through the displayer. */
  const setup = () => {
    const displayer = new FakeDisplayer();
    const services = { displayer, env: FakeEnv({ cwd: "/elsewhere" }), clock: new FakeClock(), fs: new FakeFs() } as unknown as Services;
    const program = createProgram(services).exitOverride();
    program
      .command("greet")
      .option("--json")
      .action(() => displayer.print("hello"));
    return { displayer, program };
  };

  test("--json puts the displayer in JSON mode before the command runs", async () => {
    const { displayer, program } = setup();

    await program.parseAsync(["greet", "--json"], { from: "user" });

    expect(displayer.mode).toBe("json");
    expect(displayer.printed).toEqual(["hello"]);
  });

  test("without --json, the displayer stays interactive", async () => {
    const { displayer, program } = setup();

    await program.parseAsync(["greet"], { from: "user" });

    expect(displayer.mode).toBe("interactive");
  });
});
