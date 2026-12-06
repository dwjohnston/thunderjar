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

// `capture list`, `show`, `push`, `pull` and `import`: reading the captures in the repository the command
// was run in, sharing them with a remote, and copying branches into refs. Each returns its exit code.
import { type Capture, listCaptures, type RecordKind } from "../../domain/capture/captures.ts";
import { formatCapture, formatTable, type ShownCapture } from "../../domain/capture/format.ts";
import { BRANCH_PREFIX, git, REF_PREFIX, repoRoot, STORES, type StoreKind } from "../../domain/capture/git.ts";
import { recordSubject, refName } from "../../domain/capture/names.ts";
import { pushArgs, sessionPushArgs } from "../../domain/capture/push.ts";
import type { StartRecord, TurnRecord } from "../../domain/capture/records.ts";
import type { Services } from "../../services/Services.ts";
import { importBranches } from "./branch.ts";
import { nextTurnIn, readRecordIn, startedIn } from "./store.ts";

type Git = Pick<Services, "process">;
type CommandDeps = Pick<Services, "env" | "process" | "displayer">;

/** The repository the command was run in. Outside one, says so and gives null. */
async function repository(deps: CommandDeps): Promise<string | null> {
  const root = await repoRoot(deps, deps.env.cwd);
  if (root === null) deps.displayer.printError("Not in a git repository: captures are kept in one.");
  return root;
}

/** Lists the captured sessions, from both stores, each with a verdict: a table, or with `json` the captures. */
export async function listCommand(options: { json?: boolean }, deps: CommandDeps): Promise<number> {
  const root = await repository(deps);
  if (root === null) return 1;
  const captures: Capture[] = await listCaptures(deps, root);
  if (options.json) deps.displayer.printJson(captures);
  else deps.displayer.print(formatTable(captures));
  return 0;
}

/** The session's records, start first, then its turns in order. Null when neither store has its start. */
export async function showCapture(root: string, session: string, deps: Git): Promise<ShownCapture | null> {
  try {
    refName(session, "start");
  } catch {
    return null;
  }
  const store = await startedIn(root, session, deps);
  if (store === null) return null;
  const kinds: RecordKind[] = ["start"];
  const next = await nextTurnIn(root, store, session, deps);
  for (let turn = 1; turn < next; turn++) kinds.push(`turn-${turn}`);
  const records = [];
  for (const kind of kinds) {
    records.push({ subject: recordSubject(session, kind), record: await readRecordIn<StartRecord | TurnRecord>(root, store, session, kind, deps) });
  }
  return { session, store, records };
}

/** Prints one captured session's records, from whichever store holds it: a header, then each record. */
export async function showCommand(session: string, options: { json?: boolean }, deps: CommandDeps): Promise<number> {
  const root = await repository(deps);
  if (root === null) return 1;
  const shown = await showCapture(root, session, deps);
  if (shown === null) {
    deps.displayer.printError(`No capture of session ${session}. \`thunderjar capture list\` shows the captures, and \`thunderjar capture pull\` fetches them.`);
    return 1;
  }
  if (options.json) deps.displayer.printJson(shown);
  else deps.displayer.print(formatCapture(shown));
  return 0;
}

/** The stores this repository has captures in. */
export async function localStores(root: string, deps: Git): Promise<StoreKind[]> {
  const has = async (prefix: string) => (await git(deps, root, ["for-each-ref", "--count=1", "--format=%(refname)", `${prefix}/`])) !== "";
  const found = { refs: await has(REF_PREFIX), branch: await has(BRANCH_PREFIX) };
  return STORES.filter((store) => found[store]);
}

export type TransferOptions = {
  remote: string;
  /** Fetches the captures from the remote, instead of pushing them to it. */
  fetch: boolean;
  /** Prints the git command instead of running it. */
  dryRun?: boolean;
  /** Pushes only this session's capture. */
  session?: string;
};

/** Pushes the captures to a remote, in both stores, or with `fetch`, fetches them from it. */
export async function transferCommand({ remote, fetch, dryRun, session }: TransferOptions, deps: CommandDeps): Promise<number> {
  const root = await repository(deps);
  if (root === null) return 1;
  let args: string[] | null;
  if (session === undefined) args = pushArgs({ fetch, remote }, await localStores(root, deps));
  else {
    const store = await startedIn(root, session, deps);
    if (store === null) {
      deps.displayer.printError(`No capture of session ${session}. \`thunderjar capture list\` shows the captures.`);
      return 1;
    }
    args = sessionPushArgs(remote, store, session);
  }
  if (args === null) {
    deps.displayer.print("No captures to push.");
    return 0;
  }
  if (dryRun) {
    deps.displayer.print(["git", ...args].join(" "));
    return 0;
  }
  try {
    await git(deps, root, args);
  } catch (error) {
    deps.displayer.printError(error instanceof Error ? error.message : String(error));
    return 1;
  }
  deps.displayer.print(fetch ? `Fetched the captures from ${remote}.` : `Pushed the captures to ${remote}.`);
  return 0;
}

/** Copies the captures on branches into refs, and says which. Skips refs that exist, so it can run again. */
export async function importCommand(options: { json?: boolean }, deps: CommandDeps): Promise<number> {
  const root = await repository(deps);
  if (root === null) return 1;
  const result = await importBranches(root, deps);
  if (options.json) deps.displayer.printJson(result);
  else {
    for (const ref of result.imported) deps.displayer.print(`imported ${ref}`);
    deps.displayer.print(`${result.imported.length} imported, ${result.skipped.length} already there.`);
  }
  return 0;
}
