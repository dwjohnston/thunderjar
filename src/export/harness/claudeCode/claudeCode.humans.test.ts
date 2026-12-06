// The Claude Code readers, against two real session transcripts of the nested-skills gauntlet: one
// where the human asked in plain words, one where they typed `/base` themselves.
import { describe, expect, test } from "bun:test";
import { claudeCodeSkillsInvoked, claudeCodeToolCalls } from "./claudeCode.ts";

const FIXTURES = `${import.meta.dir}/../../../../sessionFixtures/raw/claude-code`;
const PLAIN = await Bun.file(`${FIXTURES}/nested-skills-plain.jsonl`).text();
const SLASH_BASE = await Bun.file(`${FIXTURES}/nested-skills-slash-base.jsonl`).text();


describe(claudeCodeSkillsInvoked, () => {



    describe("a human asking in plain words", () => {
        test("the agent invokes base, then the nested a", () => {
            expect(claudeCodeSkillsInvoked(PLAIN)).toEqual(["base", "a"]);
        });

        test("every tool call is read, the two Skill calls among them", () => {
            expect(claudeCodeToolCalls(PLAIN).map(({ tool }) => tool)).toEqual(["Skill", "Read", "Bash", "Read", "Skill"]);
        });
    });

    describe("a human typing /base", () => {
        test("only a counts as invoked: base was loaded by the human's slash command, not a Skill call", () => {
            expect(claudeCodeSkillsInvoked(SLASH_BASE)).toEqual(["a"]);
        });

        test("every tool call is read, with no Skill call for base", () => {
            expect(claudeCodeToolCalls(SLASH_BASE).map(({ tool }) => tool)).toEqual(["Read", "Bash", "Read", "Skill"]);
        });
    });
})

