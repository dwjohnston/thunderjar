// `thunderjar show <execution> [container run]`: the command line of the show feature.
import { Command } from "commander";
import { show, type ShowOptions } from "../../../features/show/show.ts";
import { reportingConfigErrors } from "../../configErrors.ts";
import { dataDirOption } from "../../dataDir.ts";
import type { Services } from "../../services.ts";

export function createShowCommand(services: Services): Command {
  return new Command("show")
    .description(
      "Show an execution's recorded results: a row per permutation, with each metric aggregated across its iterations by its statistic, from the scores in the store, of the task's newest group of runs that compare. Runs outside it are outdated: their metrics are left out. Given a container run, show that one iteration instead: its parameters, how the agent ran, each measure's stored value, and each metric's score.",
    )
    .argument("<execution>", "the execution's ID, as listed by `thunderjar executions`")
    .argument("[container run]", "one of its container runs, as `<permutation>-<iteration>`, e.g. `1-1`, or its postrun image")
    .addOption(dataDirOption())
    .option("--json", "print it as JSON: an execution's summary, with each permutation's metrics, or a container run's record")
    .option("--metrics-hash <hash>", "show the metrics of the task's runs scored under this complete metrics hash, or a prefix of it, rather than the newest")
    .action(
      reportingConfigErrors(services, async (executionId: string, containerRun: string | undefined, options: ShowOptions & { dataDir?: string }) => {
        services.io.setExitCode(await show(executionId, containerRun, options, services));
      }),
    );
}
