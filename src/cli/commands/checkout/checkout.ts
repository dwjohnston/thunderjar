/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Model: claude-opus-5-5
 * Session Id: session_01LCLeLiw2YB851n82Y1sd8t
 * Supervising engineer: David Johnston
 *
 *
 * Humans: add your notes here
 *
 *
 */

// `thunderjar checkout <run>`: the commander definition. The work is in src/features/checkout.
import { Command } from "commander";
import { checkout, type CheckoutOptions } from "../../../features/checkout/checkout.ts";
import { reportingConfigErrors } from "../../configErrors.ts";
import { dataDirOption } from "../../dataDir.ts";
import type { Services } from "../../services.ts";

type Options = CheckoutOptions & { dataDir?: string };

export function createCheckoutCommand(services: Services): Command {
  return new Command("checkout")
    .description(
      "Bring a container run's end state back, to inspect what happened: a local branch, thunderjar/run/<test case>/<execution>/<run>, of the agent's commits and a commit of anything it left uncommitted. --shell opens a shell in its postrun image instead, on the configured runtime.",
    )
    .argument("<run>", "the container run's ID, e.g. 01K4X9J2E8MQZ3V7R5T0WABCDE-h4f9a21c8-i00")
    .option("--shell", "open a shell in its postrun image, in the workspace, instead of making a branch")
    .addOption(dataDirOption())
    .action(
      reportingConfigErrors(services, async (runId: string, { shell }: Options) => {
        services.io.setExitCode(await checkout(runId, shell === undefined ? {} : { shell }, services));
      }),
    );
}
