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

import { afterEach, describe, expect, test } from "bun:test";
import { createHttpServerService, type RunningServer } from "./HttpServer.ts";

const running: RunningServer[] = [];
afterEach(async () => {
  for (const server of running.splice(0)) await server.stop();
});

/** A real server on a free port, stopped after the test. */
function serve(options: Omit<Parameters<ReturnType<typeof createHttpServerService>["serve"]>[0], "port">) {
  const server = createHttpServerService().serve({ port: 0, ...options });
  running.push(server);
  return server;
}

describe(createHttpServerService, () => {
  test("listens on a free port for port 0, and says where", () => {
    const { url } = serve({ fetch: () => new Response("hi") });

    expect(url.hostname).toBe("localhost");
    expect(Number(url.port)).toBeGreaterThan(0);
  });

  test("answers a request with what `fetch` returns", async () => {
    const { url } = serve({ fetch: (request) => new Response(`you asked for ${new URL(request.url).pathname}`) });

    expect(await (await fetch(new URL("/milk", url))).text()).toBe("you asked for /milk");
  });

  test("serves a static route ahead of `fetch`, each time it's asked", async () => {
    const { url } = serve({ static: { "/list.json": Response.json(["milk"]) }, fetch: () => new Response("no", { status: 404 }) });

    expect(await (await fetch(new URL("/list.json", url))).json()).toEqual(["milk"]);
    expect(await (await fetch(new URL("/list.json", url))).json()).toEqual(["milk"]);
    expect((await fetch(new URL("/other", url))).status).toBe(404);
  });

  test("stops listening", async () => {
    const server = serve({ fetch: () => new Response("hi") });
    await server.stop();

    expect(fetch(server.url)).rejects.toThrow();
  });
});
