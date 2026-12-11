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
import { describe, expect, test } from "bun:test";
import { FakeDisplayer } from "./FakeDisplayer";

describe(FakeDisplayer, () => {
    test("It records what was printed, each kind apart, and writes nowhere", () => {
        const displayer = new FakeDisplayer();

        displayer.print("2 loaves");
        displayer.write("More? [y/N] ");
        displayer.printJson({ loaves: 2 });
        displayer.printError("the oven is off");
        displayer.printWarning("the flour is old");

        expect(displayer.printed).toEqual(["2 loaves"]);
        expect(displayer.written).toBe("More? [y/N] ");
        expect(displayer.json).toEqual([{ loaves: 2 }]);
        expect(displayer.errors).toEqual(["the oven is off"]);
        expect(displayer.warnings).toEqual(["the flour is old"]);
    });

    test("Its styles leave text as it is", () => {
        expect(new FakeDisplayer().paint().green("done")).toBe("done");
    });

    test("A waiting line is one printed line: its label and how it ended", () => {
        const displayer = new FakeDisplayer();

        displayer.waitingLine("Baking ... ").finish("done");
        displayer.waitingLine("Cooling ... ").fail();
        displayer.waitingLine("Slicing ... ").stop();

        expect(displayer.printed).toEqual(["Baking ... done", "Cooling ... failed"]);
    });

    test("A transient waiting line is only what it's finished with", () => {
        const displayer = new FakeDisplayer();

        displayer.waitingLine("Baking ... ", { transient: true }).finish("2 loaves");
        displayer.waitingLine("Cooling ... ", { transient: true }).fail();

        expect(displayer.printed).toEqual(["2 loaves"]);
    });

    test("Each live row is printed once, as it was when it was done or the rows stopped", () => {
        const displayer = new FakeDisplayer();
        const rows = displayer.liveRows();
        const first = rows.add("loaf 1 baking ");
        const second = rows.add("loaf 2 baking ");

        second.set("loaf 2 burnt");
        second.done();
        first.set("loaf 1 baked");
        rows.stop();
        rows.stop();

        expect(displayer.printed).toEqual(["loaf 2 burnt", "loaf 1 baked"]);
    });
});
