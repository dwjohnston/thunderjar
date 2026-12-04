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
