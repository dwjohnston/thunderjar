// The Codex readers, against two real session transcripts of the nested-skills gauntlet where the
// human typed `/base`. These are Codex's saved session logs, not the JSON events `codex exec --json`
// prints, which is what the readers parse: so today they find nothing in them.
import { describe, expect, test } from "bun:test";
import { codexSkillsInvoked, codexToolCalls } from "./codex.ts";

const FIXTURES = `${import.meta.dir}/../../../../sessionFixtures/raw/codex`;
const SLASH_BASE_4_1 = await Bun.file(`${FIXTURES}/nested-skills-slash-base-4-1.jsonl`).text();
const SLASH_BASE_4_3 = await Bun.file(`${FIXTURES}/nested-skills-slash-base-4-3.jsonl`).text();


describe(codexSkillsInvoked, () => {


    /**
     * 🙋‍♂️ In this run, Codex printed red, not green, 
     * However, the _transcript_ does not show the skill being invoked 
     * The run_is_ recorded as having invoked base, this is because it is invoked as part of result.json 
     */
    describe("a human typing /base, and the agent reading base's SKILL.md through a shell command", () => {
        test("no skill counts as invoked: the readers don't parse the saved session log", () => {
            expect(codexSkillsInvoked(SLASH_BASE_4_1)).toEqual([]);
        });

        test("no tool call is read, though the agent made seven", () => {
            expect(codexToolCalls(SLASH_BASE_4_1).map(({ tool }) => tool)).toEqual([]);
        });
    });

    describe("a human typing /base, and the agent only listing its tools", () => {
        test("no skill counts as invoked", () => {
            expect(codexSkillsInvoked(SLASH_BASE_4_3)).toEqual([]);
        });

        test("no tool call is read, though the agent made three", () => {
            expect(codexToolCalls(SLASH_BASE_4_3).map(({ tool }) => tool)).toEqual([]);
        });
    });
})
