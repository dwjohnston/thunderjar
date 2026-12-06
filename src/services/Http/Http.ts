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

/** Outbound HTTP requests, so a test can pass a FakeHttp in its place. */
export interface Http {
  /** The standard `fetch`: resolves any status, rejects only if the server can't be reached. */
  fetch(url: string | URL, init?: RequestInit): Promise<Response>;
}

/** The real network. Built only at an entry point. */
export function createHttpService(): Http {
  return { fetch: (url, init) => fetch(url, init) };
}
