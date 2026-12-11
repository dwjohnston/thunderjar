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

import { afterAll, describe, expect, test } from "bun:test";
import { createHttpService } from "./Http";

describe(createHttpService, () => {
    const http = createHttpService();
    const server = Bun.serve({
        port: 0,
        async fetch(request) {
            const path = new URL(request.url).pathname;
            if (path === "/missing") return new Response("not here", { status: 404 });
            return Response.json({ method: request.method, greeting: request.headers.get("x-greeting"), body: await request.text() });
        },
    });
    afterAll(() => server.stop(true));

    test("It sends the method, headers and body, and resolves the server's response", async () => {
        const response = await http.fetch(new URL("/echo", server.url), { method: "POST", headers: { "X-Greeting": "hello" }, body: "buy milk" });

        expect(await response.json()).toEqual({ method: "POST", greeting: "hello", body: "buy milk" });
    });

    test("An error status resolves, it doesn't reject", async () => {
        const response = await http.fetch(new URL("/missing", server.url).href);

        expect([response.status, await response.text()]).toEqual([404, "not here"]);
    });

    test("A server that can't be reached rejects", async () => {
        const closed = Bun.serve({ port: 0, fetch: () => new Response() });
        const url = closed.url.href;
        await closed.stop(true);

        await expect(http.fetch(url)).rejects.toThrow();
    });
});
