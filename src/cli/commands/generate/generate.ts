import type { Services } from "../../services.ts";
import { Command } from "commander";
import { GENERATED_FILE, generate, PARAMETERS_FOLDER } from "../../../features/generate/generate.ts";
import { reportingConfigErrors } from "../../configErrors.ts";

export function createGenerateCommand(services: Services): Command {
  return new Command("generate")
    .description(`Write the names declared under ${PARAMETERS_FOLDER}/ to ${GENERATED_FILE}, so a test case that names an undeclared parameter is a type error.`)
    .action(reportingConfigErrors(services, async () => services.io.setExitCode(await generate(services))));
}
