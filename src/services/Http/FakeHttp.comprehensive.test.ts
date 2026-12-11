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
import { FakeHttp } from "./FakeHttp";

describe(FakeHttp, () => {
    test("A method and URL script matches only that method and URL, whatever case the method is in", async () => {
        const http = new FakeHttp().on("get", "https://shop.example/basket", new Response("eggs"));

        expect(await (await http.fetch("https://shop.example/basket")).text()).toBe("eggs");
        await expect(http.fetch("https://shop.example/basket", { method: "DELETE" })).rejects.toThrow("FakeHttp: no script for DELETE https://shop.example/basket");
        await expect(http.fetch("https://shop.example/till")).rejects.toThrow("FakeHttp: no script for GET https://shop.example/till");
    });

    test("A script answers every time, each with a fresh body", async () => {
        const http = new FakeHttp().on("GET", "https://shop.example/", new Response("open"));

        expect([await (await http.fetch("https://shop.example/")).text(), await (await http.fetch("https://shop.example/")).text()]).toEqual(["open", "open"]);
    });

    test("A predicate matches on anything about the request, and the first matching script wins", async () => {
        const http = new FakeHttp()
            .on((request) => request.headers.authorization === "Bearer secret", new Response("welcome"))
            .on((request) => request.url.startsWith("https://club.example/"), new Response("members only", { status: 401 }));

        const member = await http.fetch("https://club.example/lounge", { headers: { Authorization: "Bearer secret" } });
        const guest = await http.fetch("https://club.example/lounge");

        expect([member.status, await member.text(), guest.status, await guest.text()]).toEqual([200, "welcome", 401, "members only"]);
    });

    test("A function reply answers from the request, and one that throws is a server that can't be reached", async () => {
        const http = new FakeHttp()
            .on("POST", "https://echo.example/", (request) => new Response(request.body?.toUpperCase()))
            .on("GET", "https://down.example/", () => {
                throw new TypeError("Unable to connect");
            });

        expect(await (await http.fetch("https://echo.example/", { method: "POST", body: "hello" })).text()).toBe("HELLO");
        await expect(http.fetch("https://down.example/")).rejects.toThrow("Unable to connect");
    });

    test("requests records every request in order, answered or not, with lower-case header names", async () => {
        const http = new FakeHttp().on("PUT", "https://notes.example/1", new Response(null, { status: 204 }));

        await http.fetch(new URL("https://notes.example/1"), { method: "PUT", headers: { "Content-Type": "text/plain" }, body: "buy milk" });
        await http.fetch("https://notes.example/2").catch(() => {});

        expect(http.requests).toEqual([
            { method: "PUT", url: "https://notes.example/1", headers: { "content-type": "text/plain" }, body: "buy milk" },
            { method: "GET", url: "https://notes.example/2", headers: {}, body: undefined },
        ]);
    });
});
