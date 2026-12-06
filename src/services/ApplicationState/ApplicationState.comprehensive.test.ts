import { describe, expect, test } from "bun:test";
import { createApplicationStateService, emptyApplicationState, emptyRunState, setImageStatus, setRunStatus, setUploadBacklog, updateRun } from "./ApplicationState";
import { FakeApplicationState } from "./FakeApplicationState";

describe(setRunStatus, () => {
    test("It changes only the named run, sharing the others", () => {
        const start = setRunStatus(setRunStatus(emptyRunState(), "a", "queued"), "b", "queued");

        const next = setRunStatus(start, "a", "crashed");

        expect(next.runs).toEqual({ a: { status: "crashed" }, b: { status: "queued" } });
        expect(next.runs.b).toBe(start.runs.b);
        expect(start.runs.a?.status).toBe("queued");
    });
});

describe(setImageStatus, () => {
    test("It sets one image's build status", () => {
        expect(setImageStatus(emptyRunState(), "img:1", "ready").images).toEqual({ "img:1": "ready" });
    });
});

describe(setUploadBacklog, () => {
    test("It sets the backlog", () => {
        expect(setUploadBacklog(emptyRunState(), 3).uploadBacklog).toBe(3);
    });
});

describe(createApplicationStateService, () => {
    test("It starts from the initial state given, with a manifest", () => {
        const initial = { run: { ...emptyRunState<{ executionId: string }>(), manifest: { executionId: "E1" } } };
        const state = createApplicationStateService(initial);

        state.update(updateRun((r) => setRunStatus(r, "E1-p-i1", "uploading")));

        expect(state.get().run.manifest).toEqual({ executionId: "E1" });
        expect(initial.run.runs).toEqual({});
    });

    test("updateRun leaves the state's other slices alone", () => {
        const initial = { ...emptyApplicationState(), other: 1 };
        expect(updateRun((r) => r)(initial)).toEqual(initial);
    });
});

describe("the run state's writers", () => {
    test("each changes the run state through update, on the real service and the fake", () => {
        for (const state of [createApplicationStateService(), new FakeApplicationState()]) {
            state.patchRun("a", { startedAt: 5 });
            state.patchRun("a", { status: "running" });
            state.setImageStatus("img:1", "ready");
            state.setUploadBacklog(2);
            state.addNote("first");
            state.addNote("second");
            state.addTiming("build", 30);
            state.addTiming("build", 10);
            state.updateRun((run) => ({ ...run, stopping: true }));

            expect(state.get().run).toEqual({
                runs: { a: { status: "running", startedAt: 5 } },
                images: { "img:1": "ready" },
                uploadBacklog: 2,
                notes: ["first", "second"],
                timings: { build: { count: 2, totalMs: 40, maxMs: 30 } },
                stopping: true,
            });
        }
    });

    test("the fake keeps the state after each", () => {
        const state = new FakeApplicationState();

        state.setUploadBacklog(1);
        state.setUploadBacklog(0);

        expect(state.history().map(({ run }) => run.uploadBacklog)).toEqual([0, 1, 0]);
    });
});
