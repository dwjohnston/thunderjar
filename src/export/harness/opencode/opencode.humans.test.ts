// The OpenCode readers, against a real session of the nested-skills gauntlet where the human typed
// `/base`. It's the session as `opencode export` writes it, not the JSON lines OpenCode prints as it
// runs, which is what the readers parse: so today they find nothing in it.
import { describe, expect, test } from "bun:test";
import { opencodeSkillsInvoked, opencodeToolCalls } from "./opencode.ts";

const FIXTURES = `${import.meta.dir}/../../../../sessionFixtures/raw/opencode`;
const SLASH_BASE = await Bun.file(`${FIXTURES}/nested-skills-slash-base.json`).text();


describe(opencodeSkillsInvoked, () => {
    describe("a human typing /base, and the agent calling the skill tool for base", () => {
        test("no skill counts as invoked: the readers don't parse the exported session", () => {
            expect(opencodeSkillsInvoked(SLASH_BASE)).toEqual([]);
        });

        test("no tool call is read, though the agent made three: skill, glob and read", () => {
            expect(opencodeToolCalls(SLASH_BASE).map(({ tool }) => tool)).toEqual([]);
        });
    });
})
