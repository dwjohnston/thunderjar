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

// Traces of what a command does, exported as OTLP JSON, e.g. to Honeycomb.
//
// A span finds its parent by key, not by "the current span": container runs and image builds run
// in parallel, so there's no single current span. Whatever runs in parallel opens its span under
// the ID it already has (a container run's ID, an image's name), and its own spans name that key
// as their parent. A span that names no parent goes under the root span, `tracer.root`.
import type { Clock } from "../Clock/Clock.ts";

export type Attributes = Record<string, string | number | boolean | undefined>;

export type SpanOptions = {
  /** Registers the span under this key while it's open, for spans that name it as their parent. */
  key?: string;
  /** The key of the span to nest under. Absent, the root span, if it's open. */
  parent?: string;
  attributes?: Attributes;
};

export interface Tracer {
  /** The key of the span every other one goes under unless it names its parent. */
  readonly root: string;
  /** Runs `job` as a span named `name`. A thrown error is recorded on the span, and rethrown. */
  span<T>(name: string, options: SpanOptions, job: () => Promise<T>): Promise<T>;
  /** Adds attributes to the open span registered under `key`. Does nothing if there's none. */
  annotate(key: string, attributes: Attributes): void;
  /** Exports the spans that have ended since the last flush. */
  flush(): Promise<void>;
}

export const ROOT_KEY = "root";

type AnyValue = { stringValue: string } | { intValue: string } | { doubleValue: number } | { boolValue: boolean };
export type OtlpSpan = {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  kind: number;
  startTimeUnixNano: string;
  endTimeUnixNano: string;
  attributes: { key: string; value: AnyValue }[];
  status?: { code: number; message?: string };
};
export type OtlpTraces = {
  resourceSpans: { resource: { attributes: { key: string; value: AnyValue }[] }; scopeSpans: { scope: { name: string }; spans: OtlpSpan[] }[] }[];
};

export type TracerOptions = {
  clock: Pick<Clock, "now">;
  /** `service.name`: Honeycomb names the dataset after it. */
  serviceName: string;
  /** A random hex ID of `bytes` bytes. */
  newId: (bytes: number) => string;
  /** Exports one batch. */
  send: (body: OtlpTraces) => Promise<void>;
};

type Open = { traceId: string; spanId: string; attributes: Attributes };

const nanos = (ms: number) => `${BigInt(Math.round(ms)) * 1_000_000n}`;

function valueOf(value: string | number | boolean): AnyValue {
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { boolValue: value };
  return Number.isInteger(value) ? { intValue: String(value) } : { doubleValue: value };
}

const otlpAttributes = (attributes: Attributes) =>
  Object.entries(attributes).flatMap(([key, value]) => (value === undefined ? [] : [{ key, value: valueOf(value) }]));

/** A tracer that keeps its spans in memory until `flush` sends them. Built only at an entry point. */
export function createTracerService(options: TracerOptions): Tracer {
  return new KeyedTracer(options);
}

/** Exports nothing: for when tracing is off. */
export function createNoopTracerService(): Tracer {
  return { root: ROOT_KEY, span: (_name, _options, job) => job(), annotate: () => {}, flush: async () => {} };
}

/** Sends to Honeycomb's OTLP endpoint. Throws nothing: a failed export mustn't fail a command. */
export function honeycombSender(apiKey: string, endpoint = "https://api.honeycomb.io"): TracerOptions["send"] {
  return async (body) => {
    await fetch(`${endpoint}/v1/traces`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-honeycomb-team": apiKey },
      body: JSON.stringify(body),
    }).catch(() => {});
  };
}

/** A random hex ID. */
export function randomId(bytes: number): string {
  return [...crypto.getRandomValues(new Uint8Array(bytes))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

class KeyedTracer implements Tracer {
  readonly root = ROOT_KEY;
  private readonly open = new Map<string, Open>();
  private ended: OtlpSpan[] = [];

  constructor(private readonly options: TracerOptions) {}

  async span<T>(name: string, { key, parent, attributes = {} }: SpanOptions, job: () => Promise<T>): Promise<T> {
    const { clock, newId } = this.options;
    const above = this.open.get(parent ?? ROOT_KEY);
    const span: Open = { traceId: above?.traceId ?? newId(16), spanId: newId(8), attributes: { ...attributes } };
    if (key !== undefined) this.open.set(key, span);
    const startedAt = clock.now();
    let status: OtlpSpan["status"];
    try {
      return await job();
    } catch (error) {
      status = { code: 2, message: error instanceof Error ? error.message : String(error) };
      throw error;
    } finally {
      if (key !== undefined && this.open.get(key) === span) this.open.delete(key);
      this.ended.push({
        traceId: span.traceId,
        spanId: span.spanId,
        ...(above !== undefined && { parentSpanId: above.spanId }),
        name,
        kind: 1,
        startTimeUnixNano: nanos(startedAt),
        endTimeUnixNano: nanos(clock.now()),
        attributes: otlpAttributes(span.attributes),
        ...(status !== undefined && { status }),
      });
    }
  }

  annotate(key: string, attributes: Attributes): void {
    const span = this.open.get(key);
    if (span !== undefined) Object.assign(span.attributes, attributes);
  }

  async flush(): Promise<void> {
    if (this.ended.length === 0) return;
    const spans = this.ended;
    this.ended = [];
    await this.options.send({
      resourceSpans: [
        {
          resource: { attributes: otlpAttributes({ "service.name": this.options.serviceName }) },
          scopeSpans: [{ scope: { name: "thunderjar" }, spans }],
        },
      ],
    });
  }
}
