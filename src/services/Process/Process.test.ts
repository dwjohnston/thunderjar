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

import { $ } from "bun";
import { afterAll, describe, expect, test } from "bun:test";
import { createProcessService, ProcessError } from "./Process";

describe(createProcessService, () => {
    const processes = createProcessService();
    const dir = $`mktemp -d`.text().then((out) => out.trim());
    afterAll(async () => void (await $`rm -rf ${await dir}`.quiet()));

    test("It runs a command and resolves its exit code and output", async () => {
        const result = await processes.run(["echo", "hi"]);

        expect({ exitCode: result.exitCode, stdout: result.stdout, stderr: result.stderr }).toEqual({ exitCode: 0, stdout: "hi\n", stderr: "" });
        expect([...result.stdoutBytes]).toEqual([...new TextEncoder().encode("hi\n")]);
    });

    test("A non-zero exit resolves, with its stderr", async () => {
        const result = await processes.run(["sh", "-c", "echo oops >&2; exit 3"]);

        expect({ exitCode: result.exitCode, stderr: result.stderr }).toEqual({ exitCode: 3, stderr: "oops\n" });
    });

    test("It runs in cwd, with env added to the environment, and stdin written", async () => {
        const root = await dir;
        const result = await processes.run(["sh", "-c", 'pwd; echo "$GREETING"; test -n "$PATH" && echo kept; cat'], {
            cwd: root,
            env: { GREETING: "hello" },
            stdin: "buy milk",
        });

        const realRoot = (await $`pwd`.cwd(root).text()).trim();
        expect(result.stdout).toBe(`${realRoot}\nhello\nkept\nbuy milk`);
    });

    test("runOrThrow rejects with a ProcessError naming the command and its stderr", async () => {
        const failing = processes.runOrThrow(["sh", "-c", "echo broken >&2; exit 3"]);

        await expect(failing).rejects.toBeInstanceOf(ProcessError);
        await expect(failing).rejects.toThrow("`sh -c echo broken >&2; exit 3` exited 3: broken");
        expect((await processes.runOrThrow(["echo", "fine"])).stdout).toBe("fine\n");
    });

    test("A command that can't be started rejects", async () => {
        await expect(processes.run(["no-such-command-anywhere"])).rejects.toThrow();
    });
});
