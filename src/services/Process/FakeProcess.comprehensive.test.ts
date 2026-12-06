/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Model: claude-opus-5-5
 * Session Id: session_01LCLeLiDEM5mQ2hbv6fEsGg
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

import { describe, expect, test } from "bun:test";
import { FakeProcess } from "./FakeProcess";
import { ProcessError } from "./Process";

describe(FakeProcess, () => {
    test("A script with no output exits 0, silently", async () => {
        const processes = new FakeProcess().on(["true"], {});

        expect(await processes.run(["true"])).toEqual({ exitCode: 0, stdout: "", stdoutBytes: new Uint8Array(), stderr: "" });
    });

    test("An exact argv only matches that argv, and an unmatched call rejects naming the command", async () => {
        const processes = new FakeProcess().on(["echo", "hi"], { stdout: "hi\n" });

        expect((await processes.run(["echo", "hi"])).stdout).toBe("hi\n");
        await expect(processes.run(["echo", "hi", "there"])).rejects.toThrow("FakeProcess: no script for `echo hi there`");
        await expect(processes.run(["echo"])).rejects.toThrow("FakeProcess: no script for `echo`");
    });

    test("A predicate matches on anything about the call, and the first matching script wins", async () => {
        const processes = new FakeProcess()
            .on((call) => call.argv[0] === "ls" && call.cwd === "/kitchen", { stdout: "fridge\n" })
            .on((call) => call.argv[0] === "ls", { stdout: "anything\n" });

        expect((await processes.run(["ls"], { cwd: "/kitchen" })).stdout).toBe("fridge\n");
        expect((await processes.run(["ls"], { cwd: "/garden" })).stdout).toBe("anything\n");
    });

    test("A function script answers from the call, and one that throws is a command that can't start", async () => {
        const processes = new FakeProcess()
            .on(["cat"], (call) => ({ stdout: call.stdin ?? "" }))
            .on(["missing"], () => {
                throw new Error("ENOENT: missing");
            });

        expect((await processes.run(["cat"], { stdin: "tea" })).stdout).toBe("tea");
        await expect(processes.run(["missing"])).rejects.toThrow("ENOENT: missing");
    });

    test("stdout can be scripted as bytes, and is decoded for stdout too", async () => {
        const processes = new FakeProcess().on(["head", "-c", "2"], { stdout: new Uint8Array([104, 105]) });
        const result = await processes.run(["head", "-c", "2"]);

        expect([[...result.stdoutBytes], result.stdout]).toEqual([[104, 105], "hi"]);
    });

    test("runOrThrow rejects a non-zero exit with a ProcessError, and resolves a zero one", async () => {
        const processes = new FakeProcess().on(["false"], { exitCode: 1, stderr: "nope\n" }).on(["true"], {});

        const failing = processes.runOrThrow(["false"]);
        await expect(failing).rejects.toBeInstanceOf(ProcessError);
        await expect(failing).rejects.toThrow("`false` exited 1: nope");
        expect((await processes.runOrThrow(["true"])).exitCode).toBe(0);
    });

    test("calls records every call in order, with its options, answered or not", async () => {
        const processes = new FakeProcess().on(["date"], { stdout: "Monday\n" });

        await processes.run(["date"], { cwd: "/home", env: { TZ: "UTC" } });
        await processes.run(["unknown"], { stdin: "hello" }).catch(() => {});

        expect(processes.calls).toEqual([
            { argv: ["date"], cwd: "/home", env: { TZ: "UTC" } },
            { argv: ["unknown"], stdin: "hello" },
        ]);
    });
});
