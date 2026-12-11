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
