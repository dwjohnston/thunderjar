import type { Services } from "../../services.ts";
import { Command } from "commander";
import { init } from "../../../features/init/init.ts";

export function createInitCommand(services: Services): Command {
  return new Command("init")
    .description(
      "Scaffold the .thunderjar/ configuration folder in the current directory, with two test cases, one comparing models and one comparing harnesses, and starter prompt sets and harnesses to copy. Existing files are left as they are.",
    )
    .action(async () => services.io.setExitCode(await init(services)));
}
