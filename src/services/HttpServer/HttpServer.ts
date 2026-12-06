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

/** Something served as it is at one exact path: a page built from an imported `.html` file, or a fixed response. */
export type StaticRoute = Response | Bun.HTMLBundle;

export type ServeOptions = {
  /** The port to listen on, 0 for any free one. */
  port: number;
  /** What's served at exact paths, ahead of `fetch`, e.g. `{ "/": page }`. */
  static?: Record<string, StaticRoute>;
  /** Answers every other request. */
  fetch(request: Request): Response | Promise<Response>;
  /** Rebuild a page when its files change, and reload it in the browser. */
  dev?: boolean;
};

/** A server that is listening. */
export type RunningServer = {
  /** Where it listens, e.g. `http://localhost:4300/`. */
  url: URL;
  /** Stops listening, and closes the connections still open. */
  stop(): Promise<void>;
};

/** Serving HTTP on this machine, so a test can pass a FakeHttpServer in its place. */
export interface HttpServer {
  serve(options: ServeOptions): RunningServer;
}

/** A real server, on localhost. Built only at an entry point. */
export function createHttpServerService(): HttpServer {
  return {
    serve({ port, static: routes = {}, fetch, dev = false }) {
      // Built into dist/, Bun finds a page's files relative to the working directory rather than to
      // the bundle, on every request. So a page is served from the bundle's folder.
      if (Object.values(routes).some((route) => !(route instanceof Response))) process.chdir(import.meta.dir);
      const server = Bun.serve({ port, development: dev && { hmr: true }, routes, fetch });
      return { url: server.url, stop: () => server.stop(true) };
    },
  };
}
