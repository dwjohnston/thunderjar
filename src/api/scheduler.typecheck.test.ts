/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Model: claude-opus-5-5
 * Session Id: session_01LCLeLjwKRuN66i2N9D8YCG
 * Supervising engineer: Claude
 *
 *
 * Humans: add your notes here
 *
 *
 */

// Type tests of `declareScheduler`. Checked by `bun run typecheck`, not run for behaviour: every
// `@ts-expect-error` must be a real error, and every other line must compile.
import { test } from "bun:test";
import { declareConfig, sqliteStore } from "./declarations.ts";
import { declareScheduler, pipelinedScheduler } from "./scheduler.ts";

function assertType<T>(_value: T) {}

test("extra state is typed from each read, and extra actions from each function", () => {
  declareScheduler({
    extraState: {
      freeMemoryBytes: { every: 5_000, read: async () => 8_000_000_000 },
      region: { every: 60_000, read: () => "syd" },
    },
    extraActions: {
      addMachine: async () => {},
      notify: async (message: string) => message.length,
    },
    schedule(state, actions) {
      assertType<number>(state.freeMemoryBytes);
      assertType<string>(state.region);
      assertType<number>(state.now);
      // @ts-expect-error - not declared
      void state.cpus;
      return [
        actions.buildImage(state.prerunImages[0]!),
        actions.startContainerRun(state.containerRuns[0]!),
        actions.sleep(1_000),
        actions.addMachine(),
        actions.notify("Memory is low"),
        // @ts-expect-error - notify takes a string
        actions.notify(42),
        state.freeMemoryBytes < 4e9 && actions.notify("low"),
      ];
    },
  });
});

test("a scheduler with no extra state or actions has only the built-ins", () => {
  declareScheduler({
    schedule(state, actions) {
      // @ts-expect-error - no extra state
      void state.freeMemoryBytes;
      // @ts-expect-error - no extra actions
      void actions.notify;
      return [actions.sleep(500)];
    },
  });
});

test("a config takes a declared scheduler and a default sleep", () => {
  declareConfig({
    project: "widgets",
    imageStore: null,
    runDataStore: sqliteStore({ path: "./runs.sqlite" }),
    scheduler: declareScheduler(pipelinedScheduler({ concurrency: 4 })),
    defaultSchedulerSleepMs: 1_000,
  });
});
