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

// `thunderjar checkout <run>`: brings a container run's end state back, to inspect what happened:
// as a local branch, `thunderjar/run/<test case>/<execution>/<run>`, of the agent's commits and a
// commit of what it left uncommitted, or, with `--shell`, a shell in its postrun image.
import type { Services } from "../../services.ts";
import { Command } from "commander";
import { findThunderjarRoot } from "../../../domain/config/projectFiles.ts";
import { loadProjectConfig } from "../../../domain/config/projectConfig.ts";
import { DockerContainerError, remoteRuntime } from "../../../services/Docker/dockerCli.ts";
import {
  CheckoutError,
  checkoutBundle,
  endStateBundle,
  findContainerRun,
  gitDir,
  openShell,
  parseContainerRunId,
  runBranch,
  unavailableReason,
} from "../../../features/checkout/checkout.ts";
import { remeasureRuntime } from "../../../domain/remeasure.ts";
import { reportingConfigErrors } from "../../configErrors.ts";
import { dataDirOption } from "../../dataDir.ts";

/** The services a helper writes its output and exit code with. */
type Out = Pick<Services, "displayer" | "io" | "fs" | "moduleLoader" | "runDataStore" | "runDataStoreLocation">;

type Options = { dataDir?: string; shell?: boolean };

async function checkout(services: Out, cwd: string, runId: string, { shell = false }: Options): Promise<void> {
  const fail = (reason: string) => {
    services.displayer.printError(`Can't check out ${runId}: ${reason}.`);
    services.io.setExitCode(1);
  };
  const root = await findThunderjarRoot(services, cwd);
  const { runDataStore: store } = services;
  const parsed = parseContainerRunId(runId);
  const run = parsed === undefined ? undefined : findContainerRun(await store.containerRunsOf(parsed.executionId), runId);
  if (run === undefined) {
    return fail("no container run with that ID is recorded. Its ID is `<execution>-h<permutation hash>-i<iteration>`, as `thunderjar show <execution>` lists it");
  }
  const reason = unavailableReason(run);
  if (reason !== undefined) return fail(reason);
  // Through the configured runtime, so a postrun image on a remote Docker host can be checked out too.
  const { runtime: configured } = await loadProjectConfig(services, root);
  const runtime = configured === null ? remeasureRuntime() : remoteRuntime(configured.command);
  if (shell) {
    services.io.setExitCode(await openShell(run, runtime));
    return;
  }
  if ((await gitDir(cwd)) === undefined) return fail(`checkout makes a branch in the git repository it's run in, and ${cwd} isn't in one. Use --shell to look inside its postrun image instead`);
  const branch = runBranch(run);
  try {
    await checkoutBundle(cwd, await endStateBundle(run, runtime), branch);
  } catch (error) {
    if (!(error instanceof DockerContainerError || error instanceof CheckoutError)) throw error;
    return fail(error.message);
  }
  services.displayer.print(`Checked out ${branch}`);
}

export function createCheckoutCommand(services: Services): Command {
  return new Command("checkout")
    .description(
      "Bring a container run's end state back, to inspect what happened: a local branch, thunderjar/run/<test case>/<execution>/<run>, of the agent's commits and a commit of anything it left uncommitted. --shell opens a shell in its postrun image instead, on the configured runtime.",
    )
    .argument("<run>", "the container run's ID, e.g. 01K4X9J2E8MQZ3V7R5T0WABCDE-h4f9a21c8-i00")
    .option("--shell", "open a shell in its postrun image, in the workspace, instead of making a branch")
    .addOption(dataDirOption())
    .action(reportingConfigErrors(services, async (runId: string, options: Options) => checkout(services, services.env.cwd, runId, options)));
}
