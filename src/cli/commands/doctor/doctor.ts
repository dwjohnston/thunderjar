import type { Services } from "../../services.ts";
import { Command } from "commander";
import { doctor } from "../../../features/doctor/doctor.ts";
import { reportingConfigErrors } from "../../configErrors.ts";
import { jsonOption } from "../../json.ts";

export function createDoctorCommand(services: Services): Command {
  return new Command("doctor")
    .description(
      "Check the project's setup: that thunderjar.config.ts loads, that Docker has a login for the image store's registry, and, with a runtime, that it can pull from the image store: a tiny probe image is built and pushed locally, then pulled through the runtime.",
    )
    .addOption(jsonOption())
    .action(reportingConfigErrors(services, async (options: { json?: boolean }) => services.io.setExitCode(await doctor(options, services))));
}
