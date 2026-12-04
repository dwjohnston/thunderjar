// A task's description: `tasks/<task>/description.md`, optional. Recorded on each execution of it,
// so the viewer can show it wherever the run data is read from.
import { file } from "bun";
import { PARAMETERS } from "./folders.ts";

/** The task's description, trimmed, or undefined if it has none or it's empty. */
export async function loadTaskDescription(root: string, task: string): Promise<string | undefined> {
  const description = file(`${root}/${PARAMETERS}/tasks/${task}/description.md`);
  if (!(await description.exists())) return undefined;
  return (await description.text()).trim() || undefined;
}
