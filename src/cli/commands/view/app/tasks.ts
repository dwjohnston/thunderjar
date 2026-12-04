/** How many of `items` have each `task`, most first, then by name. */
export function taskCounts(items: readonly { task: string }[]): { task: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const { task } of items) counts.set(task, (counts.get(task) ?? 0) + 1);
  return [...counts]
    .map(([task, count]) => ({ task, count }))
    .sort((a, b) => b.count - a.count || a.task.localeCompare(b.task));
}
