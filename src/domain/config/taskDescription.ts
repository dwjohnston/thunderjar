// A task's description: `tasks/<task>/description.md`, optional. `thunderjar view` reads it from
// the project as it is now, to show in the Tasks tab.
import type { Services } from "../../services/Services.ts";
import { PARAMETERS } from "./projectLayout.ts";

/** The task's description, trimmed, or undefined if it has none or it's empty. */
export async function loadTaskDescription({ fs }: Pick<Services, "fs">, root: string, task: string): Promise<string | undefined> {
  const description = `${root}/${PARAMETERS}/tasks/${task}/description.md`;
  if (!(await fs.exists(description))) return undefined;
  return (await fs.readText(description)).trim() || undefined;
}
