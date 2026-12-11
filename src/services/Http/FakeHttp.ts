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

import type { Http } from "./Http";

/** One request a FakeHttp was sent. Header names are lower case. */
export type RecordedRequest = { method: string; url: string; headers: Record<string, string>; body: string | undefined };

/**
 * A response, or a function of the request returning one. Each answer is a fresh copy, so a script
 * can answer many times. A function that throws is a server that can't be reached.
 */
export type Reply = Response | ((request: RecordedRequest) => Response | Promise<Response>);

/** Which requests a reply answers: any the predicate accepts. */
export type RequestMatcher = (request: RecordedRequest) => boolean;

/**
 * An Http that sends nothing. Each request is answered by the first script that matches it, and
 * recorded in `requests`. A request no script answers rejects, naming its method and URL.
 */
export class FakeHttp implements Http {
  /** Every request, in order, whether a script answered it or not. */
  readonly requests: RecordedRequest[] = [];
  private readonly scripts: { matches: RequestMatcher; reply: Reply }[] = [];

  /** Answers `method` requests to exactly `url` with `reply`. Earlier scripts win. Returns this, to chain. */
  on(method: string, url: string, reply: Reply): this;
  /** Answers the requests `matches` accepts with `reply`. Earlier scripts win. Returns this, to chain. */
  on(matches: RequestMatcher, reply: Reply): this;
  on(...args: [string, string, Reply] | [RequestMatcher, Reply]): this {
    if (args.length === 3) {
      const [method, url, reply] = args;
      const href = new URL(url).href;
      this.scripts.push({ matches: (request) => request.method === method.toUpperCase() && request.url === href, reply });
    } else {
      const [matches, reply] = args;
      this.scripts.push({ matches, reply });
    }
    return this;
  }

  async fetch(url: string | URL, init?: RequestInit): Promise<Response> {
    const sent = new Request(url, init);
    const request: RecordedRequest = {
      method: sent.method,
      url: sent.url,
      headers: Object.fromEntries(sent.headers),
      body: sent.body === null ? undefined : await sent.text(),
    };
    this.requests.push(request);
    const found = this.scripts.find(({ matches }) => matches(request));
    if (found === undefined) throw new Error(`FakeHttp: no script for ${request.method} ${request.url}`);
    const response = typeof found.reply === "function" ? await found.reply(request) : found.reply;
    return response.clone();
  }
}
