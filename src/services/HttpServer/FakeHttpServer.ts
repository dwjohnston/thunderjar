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

// An HttpServer that listens to nothing: a test asks a server it started directly.
import type { HttpServer, RunningServer, ServeOptions } from "./HttpServer.ts";

/** A server a FakeHttpServer started. */
export class FakeRunningServer implements RunningServer {
  readonly url: URL;
  stopped = false;

  constructor(readonly options: ServeOptions) {
    // Port 0 is "any free one": a real server would say which it got.
    this.url = new URL(`http://localhost:${options.port === 0 ? 49152 : options.port}/`);
  }

  /**
   * The response to a GET of `path`, e.g. `/api/tasks?limit=2`, or to `request`: its static route's,
   * if it has one, or else its `fetch`'s. A page is answered with an empty HTML response.
   */
  async request(path: string | Request): Promise<Response> {
    if (this.stopped) throw new Error("FakeHttpServer: the server was stopped");
    const request = typeof path === "string" ? new Request(new URL(path, this.url)) : path;
    const route = this.options.static?.[new URL(request.url).pathname];
    if (route === undefined) return this.options.fetch(request);
    return route instanceof Response ? route.clone() : new Response("", { headers: { "content-type": "text/html;charset=utf-8" } });
  }

  async stop(): Promise<void> {
    this.stopped = true;
  }
}

export class FakeHttpServer implements HttpServer {
  /** Every server started, in order, stopped or not. */
  readonly servers: FakeRunningServer[] = [];

  serve(options: ServeOptions): FakeRunningServer {
    const server = new FakeRunningServer(options);
    this.servers.push(server);
    return server;
  }

  /** The servers still listening. */
  get listening(): FakeRunningServer[] {
    return this.servers.filter((server) => !server.stopped);
  }
}
