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
import { FakeHttpServer } from "./FakeHttpServer.ts";

describe(FakeHttpServer, () => {
  test("a test asks a started server directly, by path", async () => {
    const http = new FakeHttpServer();
    const server = http.serve({ port: 8080, fetch: (request) => new Response(`you asked for ${new URL(request.url).pathname}`) });

    expect(String(server.url)).toBe("http://localhost:8080/");
    expect(await (await server.request("/milk")).text()).toBe("you asked for /milk");
  });

  test("a static route answers ahead of `fetch`, each time it's asked", async () => {
    const server = new FakeHttpServer().serve({ port: 0, static: { "/list.json": Response.json(["milk"]) }, fetch: () => new Response("no", { status: 404 }) });

    expect(await (await server.request("/list.json")).json()).toEqual(["milk"]);
    expect(await (await server.request("/list.json")).json()).toEqual(["milk"]);
    expect((await server.request("/other")).status).toBe(404);
  });

  test("port 0 gets a port of its own", () => {
    expect(new FakeHttpServer().serve({ port: 0, fetch: () => new Response() }).url.port).not.toBe("0");
  });

  test("keeps every server it started, and which are still listening", async () => {
    const http = new FakeHttpServer();
    const first = http.serve({ port: 1, fetch: () => new Response() });
    const second = http.serve({ port: 2, fetch: () => new Response() });
    await first.stop();

    expect(http.servers).toEqual([first, second]);
    expect(http.listening).toEqual([second]);
    expect(first.request("/")).rejects.toThrow("the server was stopped");
  });
});
