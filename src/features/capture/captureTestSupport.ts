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

// What capture's tests share: a repository in memory with every fake service a capture function takes,
// and a harness's hook events to run against it.
import { ADAPTERS } from "../../domain/capture/adapters.ts";
import type { HarnessId } from "../../domain/capture/records.ts";
import { FakeClock } from "../../services/Clock/FakeClock.ts";
import { FakeDisplayer } from "../../services/Displayer/FakeDisplayer.ts";
import { FakeEnv } from "../../services/Env/FakeEnv.ts";
import { FakeFs } from "../../services/Fs/FakeFs.ts";
import { FakeIo } from "../../services/Io/FakeIo.ts";
import { FakeProcess } from "../../services/Process/FakeProcess.ts";
import { FakeRandom } from "../../services/Random/FakeRandom.ts";
import { FakeGitRepo } from "../../testing/fakeGitRepo.ts";
import { capturePrompt, captureStop } from "./capture.ts";

export const REPO = "/repo";
/** 2026-03-04T05:06:07Z: when the fake clock starts. */
export const NOW = Date.UTC(2026, 2, 4, 5, 6, 7);

/** A repository at `/repo` with one commit, and the fake services, run from inside it with `variables` set. */
export function fakes(variables: Record<string, string> = {}, files: Record<string, string> = {}) {
  const repo = new FakeGitRepo(REPO);
  repo.commit("init", { "README.md": "hello\n" });
  const clock = new FakeClock(NOW);
  const process = new FakeProcess().on(repo.matches, repo.script);
  const deps = {
    env: FakeEnv({ cwd: REPO, variables: { ...variables } }),
    fs: new FakeFs(files),
    process,
    clock,
    random: new FakeRandom(clock),
    displayer: new FakeDisplayer(),
    io: new FakeIo(),
  };
  return { repo, deps };
}

export type Fakes = ReturnType<typeof fakes>;

/** A harness's hook event for `payload`, in the repository. */
export function event(deps: Fakes["deps"], payload: Record<string, unknown>, harness: HarnessId = "claude-code") {
  return ADAPTERS[harness].toEvent({ cwd: REPO, ...payload }, deps.env.variables, deps.env.cwd);
}

/**
 * One whole session: its first prompt, then a turn per entry of `turns`, each doing its work before the
 * turn ends. The clock moves on a second per session, so sessions list in the order they were made.
 */
export async function session({ deps }: Fakes, id: string, turns: (() => void)[], harness: HarnessId = "claude-code") {
  await deps.clock.advance(1000);
  await capturePrompt(event(deps, { session_id: id, prompt: `first prompt of ${id}` }, harness), deps);
  for (const [index, work] of turns.entries()) {
    if (index > 0) await capturePrompt(event(deps, { session_id: id, prompt: `prompt ${index + 1}` }, harness), deps);
    work();
    await captureStop(event(deps, { session_id: id, last_assistant_message: `done ${index + 1}` }, harness), deps);
  }
}
