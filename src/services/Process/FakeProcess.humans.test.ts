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

import type { Process } from "./Process";
import { FakeProcess } from "./FakeProcess";
import { describe, expect, it } from "bun:test";

async function countWords(processes: Process, path: string): Promise<number> {
    const { stdout } = await processes.runOrThrow(["wc", "-w", path]);
    return Number(stdout.trim().split(" ")[0]);
}

describe(countWords, () => {
    it("counts the words in the shopping list", async () => {
        const processes = new FakeProcess().on(["wc", "-w", "/shopping.txt"], { stdout: "3 /shopping.txt\n" });

        expect(await countWords(processes, "/shopping.txt")).toBe(3);
        expect(processes.calls).toEqual([{ argv: ["wc", "-w", "/shopping.txt"] }]);
    });

    it("fails when wc does", async () => {
        const processes = new FakeProcess().on(["wc", "-w", "/missing.txt"], { exitCode: 1, stderr: "wc: /missing.txt: No such file" });

        await expect(countWords(processes, "/missing.txt")).rejects.toThrow("No such file");
    });
});
