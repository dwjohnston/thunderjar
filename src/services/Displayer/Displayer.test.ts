import { describe, expect, test } from "bun:test";
import { FakeClock } from "../Clock/FakeClock";
import { FakeIo } from "../Io/FakeIo";
import { setRunStatus, emptyRunState, updateRun } from "../ApplicationState/ApplicationState";
import { FakeApplicationState } from "../ApplicationState/FakeApplicationState";
import { createDisplayerService, renderState } from "./Displayer";

describe(renderState, () => {
    test("Shows counts per run status, image statuses and the upload backlog", () => {
        let state = emptyRunState();
        state = setRunStatus(setRunStatus(state, "a", "running"), "b", "running");
        state = { ...state, images: { "img:1": "ready" }, uploadBacklog: 2 };

        expect(renderState(state, 0)).toBe(
            ["Runs: 2 running", "Images:", "  img:1  ready", "Upload backlog: 2", ""].join("\n"),
        );
    });
});

describe(createDisplayerService, () => {
    test("Interactive on a terminal: a frame each second, then a final one on stop", async () => {
        const io = new FakeIo({ stdout: "terminal" });
        const clock = new FakeClock();
        const state = new FakeApplicationState();
        const displayer = createDisplayerService({ state, clock, stdout: io.stdout, stderr: io.stderr, logPath: undefined });

        displayer.setMode("interactive");
        displayer.start();
        await clock.advance(1000);
        state.update(updateRun((s) => setRunStatus(s, "a", "running")));
        await clock.advance(1000);
        displayer.stop();
        const writes = io.stdout.text();
        await clock.advance(5000);

        expect(io.stdout.text()).toBe(writes);
        expect(writes).toContain("Runs: 1 running");
        expect(io.stderr.text()).toBe("");
    });

    test("JSON: says where the logs are on stderr, and the final state on stdout", () => {
        const io = new FakeIo();
        const state = new FakeApplicationState<{ name: string }>({ run: { manifest: { name: "t" }, runs: {}, images: {}, uploadBacklog: 0 } });
        const displayer = createDisplayerService({ state, clock: new FakeClock(), stdout: io.stdout, stderr: io.stderr, logPath: "/l.log" });

        displayer.setMode("json");
        displayer.start();
        displayer.stop();

        expect(io.stderr.text()).toBe("Logs: /l.log\n");
        expect(JSON.parse(io.stdout.text())).toEqual(state.get().run);
    });
});

describe("what a command prints", () => {
    const setup = (options: ConstructorParameters<typeof FakeIo>[0] = {}, variables: Record<string, string> = {}) => {
        const io = new FakeIo(options);
        const clock = new FakeClock();
        const displayer = createDisplayerService({ state: new FakeApplicationState(), clock, stdout: io.stdout, stderr: io.stderr, logPath: undefined, variables });
        return { io, clock, displayer };
    };

    test("Interactive: text goes to stdout, a line at a time", () => {
        const { io, displayer } = setup();

        displayer.print("2 loaves");
        displayer.write("More? [y/N] ");

        expect(io.stdout.text()).toBe("2 loaves\nMore? [y/N] ");
        expect(io.stderr.text()).toBe("");
    });

    test("JSON: text goes to stderr, so stdout holds the JSON alone", () => {
        const { io, displayer } = setup();

        displayer.setMode("json");
        displayer.print("Baking");
        displayer.printJson({ loaves: 2 });

        expect(io.stderr.text()).toBe("Baking\n");
        expect(io.stdout.text()).toBe('{\n  "loaves": 2\n}\n');
    });

    test("Errors and warnings go to stderr, plain on a pipe", () => {
        const { io, displayer } = setup();

        displayer.printError("the oven is off");
        displayer.printWarning("the flour is old");

        expect(io.stderr.text()).toBe("Error: the oven is off\nWarning: the flour is old\n");
        expect(io.stdout.text()).toBe("");
    });

    test("On a terminal, Error: is bold red and Warning: is yellow", () => {
        const { io, displayer } = setup({ stderr: "terminal" });

        displayer.printError("the oven is off");
        displayer.printWarning("the flour is old");

        expect(io.stderr.text()).toBe("\x1b[31m\x1b[1mError:\x1b[22m\x1b[39m the oven is off\n\x1b[33mWarning:\x1b[39m the flour is old\n");
    });

    test("paint colours for where text goes: stdout, or stderr in JSON mode", () => {
        const { displayer } = setup({ stdout: "terminal" });

        expect(displayer.paint().green("done")).toBe("\x1b[32mdone\x1b[39m");
        displayer.setMode("json");
        expect(displayer.paint().green("done")).toBe("done");
    });

    test("NO_COLOR turns colour off on a terminal", () => {
        const { io, displayer } = setup({ stdout: "terminal", stderr: "terminal" }, { NO_COLOR: "1" });

        displayer.printError("the oven is off");

        expect(displayer.paint().enabled).toBe(false);
        expect(io.stderr.text()).toBe("Error: the oven is off\n");
    });

    test("A waiting line on a pipe is its label, then how it ended", () => {
        const { io, displayer } = setup();

        displayer.waitingLine("Baking ... ").finish("done");

        expect(io.stdout.text()).toBe("Baking ... done\n");
    });

    test("A waiting line on a terminal counts each second on the clock until it's finished", async () => {
        const { io, clock, displayer } = setup({ stdout: "terminal" }, { NO_COLOR: "1" });

        const line = displayer.waitingLine("Baking ... ");
        await clock.advance(2000);
        line.finish("done");
        const written = io.stdout.text();
        await clock.advance(5000);

        expect(written).toBe("Baking ... 0s\x1b[2D\x1b[K1s\x1b[2D\x1b[K2s\x1b[2D\x1b[Kdone\n");
        expect(io.stdout.text()).toBe(written);
    });

    test("Live rows are redrawn in place each second, each counting up", async () => {
        const { io, clock, displayer } = setup({ stdout: "terminal" }, { NO_COLOR: "1" });

        const rows = displayer.liveRows();
        rows.add("loaf 1 ");
        await clock.advance(1000);
        rows.stop();

        expect(io.stdout.text()).toBe("loaf 1 0s\n\x1b[1F\x1b[Jloaf 1 1s\n\x1b[1F\x1b[Jloaf 1 1s\n");
    });
});
