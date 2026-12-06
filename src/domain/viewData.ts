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

// What the viewer shows, worked out from the run data store: by `thunderjar view`'s server, and by
// the viewer's app itself when it reads a store without that server.
import type { ContainerRunRecord, ExecutionRecord, RunDataStore } from "../services/RunDataStore/RunDataStore.ts";
import type { SupabaseConfig } from "../services/RunDataStore/supabaseReader.ts";
import { type ExecutionSummary as Summary, type StoredScores, summariseExecution } from "./executionSummary.ts";
import type { RunTotals } from "./runFacts.ts";

/** An execution as the list shows it: its record, and its container runs' tokens and cost. */
export type ExecutionSummary = ExecutionRecord & { totals: RunTotals };

/** One execution as its page shows it: its summary, as `show --json` prints it, and its container runs. */
export type ExecutionPage = { summary: Summary; containerRuns: ContainerRunRecord[] };

/** A task as its row shows it: its description, as the store has it from its last scoring. */
export type TaskInfo = { task: string; description?: string };

/** A task and how many executions ran it, as the Tasks tab lists it. */
export type TaskCount = { task: string; executions: number };

/** One page of a list, and how many items the whole list has. */
export type Page<T> = { items: T[]; total: number };

/** Which page of executions to list: `limit` of them from `offset`, of `task` only if given. */
export type ExecutionsQuery = { offset: number; limit: number; task?: string };

/** How the page should read its data, as its server's `view-config.json` says. */
export type ViewConfig = { source: "api" } | ({ source: "supabase" } & SupabaseConfig);

export const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 200;

/** The executions query in `url`'s search params, defaulting to the first page. */
export function executionsQuery(url: URL): ExecutionsQuery {
  const int = (name: string, fallback: number) => {
    const n = Number(url.searchParams.get(name) ?? fallback);
    return Number.isInteger(n) && n >= 0 ? n : fallback;
  };
  const task = url.searchParams.get("task") ?? undefined;
  return { offset: int("offset", 0), limit: Math.min(int("limit", DEFAULT_PAGE_SIZE) || DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE), ...(task && { task }) };
}

/** Each task in `executions` and how many ran it, most first, then by name. */
export function countTasks(executions: readonly { task: string }[]): TaskCount[] {
  const counts = new Map<string, number>();
  for (const { task } of executions) counts.set(task, (counts.get(task) ?? 0) + 1);
  return [...counts].map(([task, executions]) => ({ task, executions })).sort((a, b) => b.executions - a.executions || a.task.localeCompare(b.task));
}

/**
 * The store's scores of `execution`'s runs, and how its task's runs compare, showing the group whose
 * metrics hash is, or starts with, `metricsHash`, or else the newest.
 */
export async function storedScoresOf(store: Pick<RunDataStore, "scoresOf" | "comparisonOf">, execution: ExecutionRecord, metricsHash?: string): Promise<StoredScores> {
  const [scores, newest] = await Promise.all([store.scoresOf(execution.executionId), store.comparisonOf(execution.task)]);
  const wanted = metricsHash === undefined ? undefined : newest.groups.find((g) => g.metricsHash.startsWith(metricsHash))?.metricsHash;
  const comparison = wanted !== undefined && wanted !== newest.shown ? await store.comparisonOf(execution.task, wanted) : newest;
  return { comparison, scores };
}

/** What `executionPage` reads the store with. */
export type ExecutionPageStore = Pick<RunDataStore, "getExecution" | "containerRunsOf" | "scoresOf" | "comparisonOf">;

/**
 * Execution `id` as its page shows it, its metrics of the group of its task's runs `metricsHash`
 * names, or else the newest. Undefined if the store has no such execution.
 */
export async function executionPage(store: ExecutionPageStore, id: string, metricsHash?: string): Promise<ExecutionPage | undefined> {
  const [execution, containerRuns] = await Promise.all([store.getExecution(id), store.containerRunsOf(id)]);
  if (execution === undefined) return undefined;
  const stored = await storedScoresOf(store, execution, metricsHash);
  return { summary: summariseExecution(execution, containerRuns, stored), containerRuns };
}

/** `task`, and its description as the store has it. */
export async function taskInfo(store: Pick<RunDataStore, "comparisonOf">, task: string): Promise<TaskInfo> {
  const { description } = await store.comparisonOf(task);
  return { task, ...(description !== undefined && { description }) };
}

/** The read-only schema the viewer reads beside a postgresStore's `schema`: the one the store's migrations make. */
export const viewerSchemaOf = (schema: string) => `${schema}_viewer`;
