// A task's description: `tasks/<task>/description.md`, optional. `thunderjar view` reads it from
// the project as it is now, to show in the Tasks tab.
/* oxlint-disable thunderjar/no-ambient-nondeterminism -- allowlisted until it takes its services: see scripts/oxlint/README.md */
import { file } from "bun";
import { PARAMETERS } from "./folders.ts";

/** The task's description, trimmed, or undefined if it has none or it's empty. */
export async function loadTaskDescription(root: string, task: string): Promise<string | undefined> {
  const description = file(`${root}/${PARAMETERS}/tasks/${task}/description.md`);
  if (!(await description.exists())) return undefined;
  return (await description.text()).trim() || undefined;
}
