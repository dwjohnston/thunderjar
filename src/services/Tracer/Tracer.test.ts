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
import { describe, expect, it } from "bun:test";
import { FakeClock } from "../Clock/FakeClock";
import { createTracerService, type OtlpTraces } from "./Tracer";

/** A tracer whose exports land in `sent`, on a clock the test moves. */
function tracer() {
  const clock = new FakeClock(1_000);
  const sent: OtlpTraces[] = [];
  let id = 0;
  const service = createTracerService({
    clock,
    serviceName: "bakery",
    newId: (bytes) => (++id).toString(16).padStart(bytes * 2, "0"),
    send: async (body) => void sent.push(body),
  });
  return { clock, sent, service };
}

const spansOf = (sent: OtlpTraces[]) => sent.flatMap((body) => body.resourceSpans.flatMap((r) => r.scopeSpans.flatMap((s) => s.spans)));

describe(createTracerService, () => {
  it("nests a span under the span registered with its parent's key", async () => {
    const { clock, sent, service } = tracer();

    await service.span("bake", { key: "cake" }, async () => {
      await service.span("mix", { parent: "cake" }, async () => void (await clock.advance(10)));
    });
    await service.flush();

    const [mix, bake] = spansOf(sent);
    expect(bake).toMatchObject({ name: "bake", startTimeUnixNano: "1000000000", endTimeUnixNano: "1010000000" });
    expect(bake?.parentSpanId).toBeUndefined();
    expect(mix).toMatchObject({ name: "mix", traceId: bake?.traceId, parentSpanId: bake?.spanId });
  });

  it("keeps parallel jobs apart by their keys", async () => {
    const { sent, service } = tracer();

    await service.span("bake", { key: "oven" }, () =>
      Promise.all(["cake", "bread"].map((item) => service.span(item, { key: item }, () => service.span("cool", { parent: item }, async () => {})))),
    );
    await service.flush();

    const spans = spansOf(sent);
    const idOf = (name: string) => spans.find((span) => span.name === name)?.spanId;
    const coolings = spans.filter((span) => span.name === "cool").map((span) => span.parentSpanId);
    expect(coolings.sort()).toEqual([idOf("cake"), idOf("bread")].sort());
  });

  it("puts a span without a parent under the root span", async () => {
    const { sent, service } = tracer();

    await service.span("open shop", { key: service.root }, () => service.span("sweep", {}, async () => {}));
    await service.flush();

    const [sweep, open] = spansOf(sent);
    expect(sweep?.parentSpanId).toBe(open?.spanId);
  });

  it("records a thrown error on the span, and rethrows it", async () => {
    const { sent, service } = tracer();

    const baking = service.span("bake", {}, async () => {
      throw new Error("burnt");
    });

    expect(baking).rejects.toThrow("burnt");
    await baking.catch(() => {});
    await service.flush();
    expect(spansOf(sent)[0]?.status).toEqual({ code: 2, message: "burnt" });
  });

  it("adds attributes to an open span by its key", async () => {
    const { sent, service } = tracer();

    await service.span("bake", { key: "cake", attributes: { flavour: "lemon" } }, async () => service.annotate("cake", { layers: 3 }));
    await service.flush();

    expect(spansOf(sent)[0]?.attributes).toEqual([
      { key: "flavour", value: { stringValue: "lemon" } },
      { key: "layers", value: { intValue: "3" } },
    ]);
  });

  it("sends nothing when no span has ended", async () => {
    const { sent, service } = tracer();

    await service.flush();

    expect(sent).toEqual([]);
  });
});
