// The Copilot readers, against a real session transcript of the nested-skills gauntlet, where the
// human typed `/base` themselves.
import { describe, expect, test } from "bun:test";
import { copilotSkillsInvoked, copilotToolCalls } from "./copilot.ts";

const FIXTURES = `${import.meta.dir}/../../../../sessionFixtures/raw/copilot`;
const SLASH_BASE = await Bun.file(`${FIXTURES}/nested-skills-slash-base.jsonl`).text();


describe(copilotSkillsInvoked, () => {



    /**
 * 🙋‍♂️ In this test case sonnet genuinely did not invoke the /a skill so it doesn't appear. 
 * However, the /base skill does appear 
 */
    describe("a human typing /base", () => {
        test("base counts as invoked: Copilot leaves /base in the prompt, and the agent calls the skill tool itself", () => {
            expect(copilotSkillsInvoked(SLASH_BASE)).toEqual(["base"]);
        });

        test("every tool call is read, the skill call for base among them, with none for the nested a", () => {
            expect(copilotToolCalls(SLASH_BASE).map(({ tool }) => tool)).toEqual(["skill", "glob", "view"]);
        });
    });
})
