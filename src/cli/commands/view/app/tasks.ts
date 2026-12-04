import type { TaskCount } from "../view.ts";

/** Each task in `executions` and how many ran it, most first, then by name. */
export function countTasks(executions: readonly { task: string }[]): TaskCount[] {
  const counts = new Map<string, number>();
  for (const { task } of executions) counts.set(task, (counts.get(task) ?? 0) + 1);
  return [...counts].map(([task, executions]) => ({ task, executions })).sort((a, b) => b.executions - a.executions || a.task.localeCompare(b.task));
}

/** The Tasks tab's state: whether it's detailed, and which tasks are open. */
export type TasksState = { detailed: boolean; open: ReadonlySet<string> };

/** The Tasks tab's state from its hash's query, e.g. `?view=detailed&open=a,b`. Missing parts are defaults. */
export function parseTasksQuery(query: string): TasksState {
  const params = new URLSearchParams(query);
  const open = params.get("open");
  return { detailed: params.get("view") === "detailed", open: new Set(open ? open.split(",") : []) };
}

/** The hash for the Tasks tab in `state`, leaving out what's default. */
export function tasksHash({ detailed, open }: TasksState): string {
  const params = new URLSearchParams();
  if (detailed) params.set("view", "detailed");
  if (open.size > 0) params.set("open", [...open].join(","));
  const query = params.toString().replaceAll("%2C", ",");
  return query ? `#/tasks?${query}` : "#/tasks";
}
