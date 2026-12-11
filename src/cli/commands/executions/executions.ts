// `thunderjar executions [test case]`: the command line of the executions feature.
import { Command } from "commander";
import { executions, FOLDER } from "../../../features/executions/executions.ts";
import { reportingConfigErrors } from "../../configErrors.ts";
import { dataDirOption } from "../../dataDir.ts";
import { jsonOption } from "../../json.ts";
import type { Services } from "../../services.ts";

export function createExecutionsCommand(services: Services): Command {
  return new Command("executions")
    .description(
      "List past executions from the run data store, newest first: each one's ID, its test case, when it started (in UTC), its permutations and iterations, and whether it's running, complete or failed.",
    )
    .argument("[test case]", `list only the executions of this test case, declared in ${FOLDER}/test-cases/<test case>.ts`)
    .addOption(dataDirOption())
    .addOption(jsonOption())
    .action(
      reportingConfigErrors(services, async (testCase: string | undefined, options: { dataDir?: string; json?: boolean }) => {
        services.io.setExitCode(await executions({ ...(testCase !== undefined && { testCase }), ...(options.json !== undefined && { json: options.json }) }, services));
      }),
    );
}
