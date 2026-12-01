/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Model: claude-opus-5-5
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */
import type { Clock } from "../Clock/Clock.ts";
import { type Attributes, createTracerService, type OtlpSpan, type OtlpTraces, type SpanOptions, type Tracer } from "./Tracer.ts";

/** A span as a test checks it: its parent by name, not by ID. */
export type RecordedSpan = { name: string; parent?: string; attributes: Attributes; error?: string };

/** The real tracer, on the test's clock, with counted IDs, keeping what it would send. */
export class FakeTracer implements Tracer {
  private readonly sent: OtlpSpan[] = [];
  private readonly inner: Tracer;

  constructor(clock: Pick<Clock, "now">) {
    let id = 0;
    this.inner = createTracerService({
      clock,
      serviceName: "test",
      newId: (bytes) => (++id).toString(16).padStart(bytes * 2, "0"),
      send: async (body: OtlpTraces) => void this.sent.push(...body.resourceSpans.flatMap((r) => r.scopeSpans.flatMap((s) => s.spans))),
    });
  }

  get root(): string {
    return this.inner.root;
  }

  span<T>(name: string, options: SpanOptions, job: () => Promise<T>): Promise<T> {
    return this.inner.span(name, options, job);
  }

  annotate(key: string, attributes: Attributes): void {
    this.inner.annotate(key, attributes);
  }

  flush(): Promise<void> {
    return this.inner.flush();
  }

  /** Every span that has ended, in the order they ended. */
  async spans(): Promise<RecordedSpan[]> {
    await this.inner.flush();
    const nameOf = new Map(this.sent.map((span) => [span.spanId, span.name]));
    return this.sent.map((span) => ({
      name: span.name,
      ...(span.parentSpanId !== undefined && { parent: nameOf.get(span.parentSpanId) }),
      attributes: Object.fromEntries(span.attributes.map(({ key, value }) => [key, Object.values(value)[0]])),
      ...(span.status?.message !== undefined && { error: span.status.message }),
    }));
  }
}
