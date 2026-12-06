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

// What `thunderjar run --dry-run` shows: the manifest, as the displayer draws it for a terminal.
import { describe, expect, test } from "bun:test";
import { showOverrides } from "../../domain/config/overrides.ts";
import { agentEnd, failureHint, knownCost } from "../../domain/runFacts.ts";
import { RUN_SCRIPT_PATH } from "../../domain/runScript.ts";
import { renderRun } from "../../services/Displayer/renderRun/renderRun.ts";
import { run } from "./run.ts";
import { type FakeServices, servicesFor } from "./testing/project.ts";

/** The frame of `services`' run state, as src/main.ts has the displayer draw it, each prerun image's hash replaced. */
const frame = (services: FakeServices) =>
  renderRun(services.state.get().run, services.clock.now(), {
    cwd: services.env.cwd,
    wording: { agentEnd, failureHint, knownCost, overrides: showOverrides, command: `sh ${RUN_SCRIPT_PATH}` },
  }).replaceAll(/(?<=thunderjar-prerun:)[0-9a-f]{8}/g, "<HASH>");

describe("--dry-run", () => {
  test("two-harnesses: one permutation per harness, one iteration each, and only the harness that needs a variable is given it", async () => {
    const services = servicesFor();

    const exitCode = await run("two-harnesses", { dryRun: true }, services);

    expect(exitCode).toBe(0);
    expect(services.displayer.errors).toEqual([]);
    expect(frame(services)).toBe(`Execution 01exec

Permutation 1: prerun image thunderjar-prerun:<HASH>
  Iteration 1: postrun image thunderjar-postrun:01exec-1-1
    env:      ALPHA_KEY
    command:  sh /thunderjar/thunderjar-run.sh

Permutation 2: prerun image thunderjar-prerun:<HASH>
  Iteration 1: postrun image thunderjar-postrun:01exec-2-1
    command:  sh /thunderjar/thunderjar-run.sh
`);
  });
});
