/** `items` grouped by their `task`, most first, then by name. Each group keeps its items' order. */
export function byTask<T extends { task: string }>(items: readonly T[]): { task: string; items: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const group = groups.get(item.task);
    if (group) group.push(item);
    else groups.set(item.task, [item]);
  }
  return [...groups]
    .map(([task, items]) => ({ task, items }))
    .sort((a, b) => b.items.length - a.items.length || a.task.localeCompare(b.task));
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
