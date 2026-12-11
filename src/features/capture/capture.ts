/*
 * 🤖 This file was created with AI
 *
 * Harness: Claude Code
 * Model: claude-opus-5-5
 * Session Id: 2c687305-6347-4bf9-986d-08bb47278936
 *
 * Humans: add your notes here
 */

// What the hooks do: on a prompt, snapshot the working tree as the session's `start` record, or keep the
// prompt for the turn; at the end of a turn, snapshot it as `turn-<n>`. The records go into one of two
// stores (store.ts): by default, under refs/thunderjar/capture/<session>/, each a commit on no branch
// under an annotated tag whose message is the record as JSON; or, with THUNDERJAR_CAPTURE_STORE=branch,
// as commits on refs/heads/thunderjar/capture/<session>. The branch, the index and the working tree are
// left as they are.
import { ADAPTERS, type Adapter, type CaptureEvent, isHarness, parseCliVersion } from "../../domain/capture/adapters.ts";
import { git, gitSucceeds, repoRoot, tryGit } from "../../domain/capture/git.ts";
import type { HarnessId, StartRecord, TurnRecord } from "../../domain/capture/records.ts";
import { captureEnabled, configuredStore } from "../../domain/capture/settings.ts";
import { modelsOf, versionOf } from "../../domain/capture/transcript.ts";
import type { Services } from "../../services/Services.ts";
import { addPending, clearPending, logError, readPending, readTranscript, verboseLogger } from "./files.ts";
import { snapshotTree, treeOf } from "./git.ts";
import { nextTurnIn, readRecordIn, startedIn, writeRecordIn } from "./store.ts";

/** What a hook uses: the environment, the repository's files, git, the time, and an ID for its copy of the index. */
export type HookDeps = Pick<Services, "env" | "fs" | "process" | "clock" | "random">;

const now = (deps: Pick<Services, "clock">) => new Date(deps.clock.now()).toISOString();

/** The version the harness's own CLI prints, or null if it can't be run or prints none. */
async function cliVersion(adapter: Adapter, deps: Pick<Services, "process">): Promise<string | null> {
  if (adapter.versionCommand === null) return null;
  try {
    const result = await deps.process.run(adapter.versionCommand);
    return result.exitCode === 0 ? parseCliVersion(result.stdout) : null;
  } catch {
    return null;
  }
}

export type PromptResult =
  | { captured: "nothing" }
  | { captured: "start"; ref: string; commit: string; record: StartRecord }
  | { captured: "pending" };

/**
 * On the session's first prompt, snapshots the working tree as its start. On a later one, leaves the
 * prompt in `<git-dir>/thunderjar/<session>/pending.json` for `captureStop`.
 */
export async function capturePrompt(event: CaptureEvent, deps: HookDeps): Promise<PromptResult> {
  const variables = deps.env.variables;
  if (!captureEnabled(variables)) return { captured: "nothing" };
  const log = verboseLogger(event.cwd, "prompt", deps);
  await log(`${event.harness} session ${event.sessionId}, cwd ${event.cwd}`);
  const root = await repoRoot(deps, event.cwd);
  if (!root) return { captured: "nothing" };

  const { sessionId } = event;
  const prompt = event.prompt ?? "";
  const store = configuredStore(variables);
  const existing = await startedIn(root, sessionId, deps);
  if (existing) {
    await addPending(root, sessionId, prompt, deps);
    await log(`start exists in the ${existing} store: prompt (${prompt.length} chars) added to pending`);
    return { captured: "pending" };
  }

  const entries = await readTranscript(event.transcriptPath, deps);
  const headAtStart = await tryGit(deps, root, ["rev-parse", "--verify", "--quiet", "HEAD"]);
  const branch = (await tryGit(deps, root, ["branch", "--show-current"])) || null;
  await log(`first prompt: branch ${branch ?? "(detached)"}, HEAD ${headAtStart ?? "(none)"}, ${entries.length} transcript entries`);
  const tree = await snapshotTree(root, deps);
  const dirty = tree !== (await treeOf(root, headAtStart, deps));
  await log(`snapshot tree ${tree}${dirty ? " (dirty)" : ""}`);

  const record: StartRecord = {
    schemaVersion: 1,
    kind: "start",
    capturedAt: now(deps),
    prompt,
    agent: {
      harness: event.harness,
      harnessVersion: event.harnessVersion ?? (await cliVersion(ADAPTERS[event.harness], deps)) ?? versionOf(entries),
      harnessSurface: event.harnessSurface ?? null,
      effort: event.effort ?? null,
      sessionId,
      transcriptPath: event.transcriptPath ?? null,
      permissionMode: event.permissionMode ?? null,
    },
    repository: { root, branch, headAtStart, dirty },
  };
  const { ref, commit } = await writeRecordIn(root, store, { sessionId, kind: "start", tree, head: headAtStart, record }, deps);
  await log(`wrote ${ref} -> ${commit}`);
  return { captured: "start", ref, commit, record };
}

export type StopResult = { captured: false } | { captured: true; ref: string; commit: string; record: TurnRecord };

/** Snapshots the working tree at the end of a turn, as the session's next `turn-<n>`. */
export async function captureStop(event: CaptureEvent, deps: HookDeps): Promise<StopResult> {
  const variables = deps.env.variables;
  if (!captureEnabled(variables)) return { captured: false };
  const log = verboseLogger(event.cwd, "stop", deps);
  await log(`${event.harness} session ${event.sessionId}, cwd ${event.cwd}`);
  const root = await repoRoot(deps, event.cwd);
  if (!root) return { captured: false };
  const { sessionId } = event;
  // A session stays in the store its start is in; an invalid THUNDERJAR_CAPTURE_STORE still fails here.
  configuredStore(variables);
  const store = await startedIn(root, sessionId, deps);
  if (!store) {
    await log(`no start for session ${sessionId}: nothing to capture`);
    return { captured: false };
  }

  const start = await readRecordIn<StartRecord>(root, store, sessionId, "start", deps);
  const turn = await nextTurnIn(root, store, sessionId, deps);
  const previousHead =
    turn === 1 ? start.repository.headAtStart : (await readRecordIn<TurnRecord>(root, store, sessionId, `turn-${turn - 1}`, deps)).repository.headAtStop;

  const headAtStop = await tryGit(deps, root, ["rev-parse", "--verify", "--quiet", "HEAD"]);
  await log(`turn ${turn}: previous HEAD ${previousHead ?? "(none)"}, HEAD ${headAtStop ?? "(none)"}`);
  const tree = await snapshotTree(root, deps);
  await log(`snapshot tree ${tree}`);

  const lines = (output: string) => output.split("\n").filter(Boolean);
  const agentCommits = headAtStop ? lines(await git(deps, root, ["log", "--reverse", "--format=%H %s", previousHead ? `${previousHead}..HEAD` : "HEAD"])) : [];
  const leftUncommitted = lines(
    headAtStop ? await git(deps, root, ["diff", "--name-only", "--no-renames", headAtStop, tree]) : await git(deps, root, ["ls-tree", "-r", "--name-only", tree]),
  );
  const isAncestor = async (base: string | null) =>
    base === null || (headAtStop !== null && (await gitSucceeds(deps, root, ["merge-base", "--is-ancestor", base, headAtStop])));
  const historyRewritten = !(await isAncestor(start.repository.headAtStart)) || !(await isAncestor(previousHead));

  const prompts = (await readPending(root, sessionId, deps)).prompts.map((prompt) => prompt.text);
  const entries = event.harness === "claude-code" ? await readTranscript(event.transcriptPath, deps) : [];
  const model = event.model ?? null;

  const record: TurnRecord = {
    schemaVersion: 1,
    kind: "turn",
    capturedAt: now(deps),
    turn,
    prompt: turn === 1 ? null : (prompts[0] ?? null),
    laterPrompts: turn === 1 ? prompts : prompts.slice(1),
    agent: {
      harness: event.harness,
      harnessVersion: event.harnessVersion ?? start.agent.harnessVersion ?? versionOf(entries),
      harnessSurface: event.harnessSurface ?? null,
      model,
      models: event.harness === "claude-code" ? modelsOf(entries) : model ? [model] : [],
      turnId: event.turnId ?? null,
      effort: event.effort ?? null,
      sessionId,
      transcriptPath: event.transcriptPath ?? start.agent.transcriptPath,
      permissionMode: event.permissionMode ?? null,
    },
    repository: { branch: (await tryGit(deps, root, ["branch", "--show-current"])) || null, headAtStop, agentCommits, leftUncommitted, historyRewritten },
    lastAssistantMessage: event.lastAssistantMessage ?? null,
  };
  await log(`${agentCommits.length} agent commits, ${leftUncommitted.length} files uncommitted, ${prompts.length} pending prompts, historyRewritten ${historyRewritten}`);
  const { ref, commit } = await writeRecordIn(root, store, { sessionId, kind: `turn-${turn}`, tree, head: headAtStop, record }, deps);
  await log(`wrote ${ref} -> ${commit}${store === "branch" ? ` (turn-${turn})` : ""}`);
  await clearPending(root, sessionId, deps);
  return { captured: true, ref, commit, record };
}

export const HOOKS = ["prompt", "stop"] as const;
export type Hook = (typeof HOOKS)[number];

/**
 * A hook's whole run: `input` is the JSON the harness passed on stdin. Never throws and never prints,
 * so it can't fail or change the agent's session: errors go to `.thunderjar/logs/capture.log`.
 */
export async function runHook(hook: Hook, harness: HarnessId, input: string, deps: HookDeps): Promise<void> {
  const variables = deps.env.variables;
  if (!captureEnabled(variables)) return;
  const adapter = ADAPTERS[harness];
  if (!adapter.runningUnder(variables)) return;
  let cwd = deps.env.cwd;
  try {
    const event = adapter.toEvent(JSON.parse(input) as Record<string, unknown>, variables, cwd);
    cwd = event.cwd;
    await (hook === "prompt" ? capturePrompt(event, deps) : captureStop(event, deps));
  } catch (error) {
    await logError(cwd, hook, error, deps);
  }
}

/**
 * `thunderjar capture prompt|stop --harness <harness>`: runs the hook on the JSON the harness passed on
 * stdin. Does nothing for an unknown harness, prints nothing, and never throws.
 */
export async function runHookFromStdin(hook: Hook, harness: string | undefined, deps: HookDeps & Pick<Services, "io">): Promise<void> {
  if (harness === undefined || !isHarness(harness)) return;
  await runHook(hook, harness, await deps.io.stdin.readAll(), deps);
}
