import type { Services } from "../../services.ts";
import type { WaitingLine } from "../../../services/Displayer/Displayer.ts";
import { Command } from "commander";
import { findThunderjarRoot } from "../../../domain/config/projectFiles.ts";
import { loadProjectConfig } from "../../../domain/config/projectConfig.ts";
import { DockerBuildError, DockerPullError, DockerPushError, DockerUnavailableError } from "../../../services/Docker/dockerCli.ts";
import { checkImageStore, ImageStoreLoginError } from "../../../domain/imageStore.ts";
import { probeRuntime } from "../../../features/doctor/runtimeProbe.ts";
import { RunDataStoreError } from "../../../services/RunDataStore/RunDataStore.ts";
import { reportingConfigErrors } from "../../configErrors.ts";
import { jsonOption } from "../../json.ts";

/** The services a helper writes its output and exit code with. */
type Out = Pick<Services, "displayer" | "io" | "fs" | "moduleLoader" | "runDataStore" | "runDataStoreLocation" | "hostDocker" | "runtimeDocker" | "process" | "env" | "random">;

const STEP_LABEL = { build: "Building", push: "Pushing", pull: "Pulling through the runtime" } as const;

/** One of doctor's checks, as `--json` prints it: `none` if there's nothing to check. */
export type DoctorCheck = {
  check: "config" | "runDataStore" | "imageStore" | "runtime";
  status: "ok" | "none" | "failed";
  /** The run data store's database, the image store's repository, or the runtime's command. */
  target?: string;
  /** Why it failed. */
  error?: string;
};

/** Why `error`, thrown by a check, failed it, or undefined if it isn't a failed check. */
function failure(error: unknown): string | undefined {
  if (error instanceof RunDataStoreError) return error.message;
  if (error instanceof DockerUnavailableError) return `Docker can't be reached: ${error.message}`;
  if (error instanceof ImageStoreLoginError) return error.message;
  if (error instanceof DockerBuildError) return `Building the probe image failed: ${error.message}`;
  if (error instanceof DockerPushError) return `Pushing the probe image to the image store failed: ${error.message}`;
  if (error instanceof DockerPullError) {
    return `The runtime couldn't pull from the image store: ${error.message}\nMake sure the runtime can reach the registry and is logged in to it.`;
  }
  return undefined;
}

/**
 * Checks the setup of the nearest `.thunderjar/` folder in `cwd` or above it: that its config
 * loads, that a Postgres run data store can be reached and has its tables, that Docker can be reached and has a login for the image store's registry, and, with a
 * runtime, that a probe image pushed to the image store can be pulled through the runtime.
 * Exits 1, saying why, at the first check that fails. With `json`, prints each check as JSON
 * once it's done, `{ ok, checks }`, the failed one with its error, which is also written to stderr.
 */
async function doctor(services: Out, cwd: string, json = false): Promise<void> {
  const root = await findThunderjarRoot(services, cwd);
  const { imageStore, runtime, runDataStore } = await loadProjectConfig(services, root);
  const checks: DoctorCheck[] = [{ check: "config", status: "ok" }];
  services.displayer.print("Config ... ok");
  // The line that's waiting for how its check ends.
  let line: WaitingLine | undefined;
  // The check that's going, so a failure is put down to it.
  let current: DoctorCheck | undefined;
  try {
    // A SQLite file creates its own tables: only a Postgres database can be missing them.
    if (runDataStore.kind === "postgres") {
      const { runDataStore: store } = services;
      const where = await services.runDataStoreLocation();
      current = { check: "runDataStore", status: "ok", target: where };
      line = services.displayer.waitingLine(`Run data store, ${where} ... `);
      await store.check();
      line.finish("ok");
      line = undefined;
      checks.push(current);
      current = undefined;
    }
    if (imageStore === null) {
      checks.push({ check: "imageStore", status: "none" });
      services.displayer.print("Image store ... none: images stay in the local Docker daemon");
    } else {
      current = { check: "imageStore", status: "ok", target: imageStore.repository };
      line = services.displayer.waitingLine(`Docker login for ${imageStore.repository} ... `);
      await checkImageStore(services, imageStore);
      line.finish("ok");
      line = undefined;
      checks.push(current);
      current = undefined;
    }
    if (runtime === null || imageStore === null) {
      checks.push({ check: "runtime", status: "none" });
      services.displayer.print("Runtime ... none: containers run on the local Docker daemon");
      return;
    }
    current = { check: "runtime", status: "ok", target: runtime.command.join(" ") };
    services.displayer.print(`Runtime: \`${runtime.command.join(" ")}\``);
    await probeRuntime(services, imageStore, {
      onStep: (s, target) => {
        line = services.displayer.waitingLine(`  ${STEP_LABEL[s]} ${target} ... `);
      },
      onStepDone: () => {
        line?.finish("ok");
        line = undefined;
      },
    });
    checks.push(current);
    current = undefined;
    services.displayer.print("The runtime can run images from the image store.");
  } catch (error) {
    line?.fail();
    const message = failure(error);
    if (message === undefined) throw error;
    services.displayer.printError(message);
    if (current !== undefined) checks.push({ ...current, status: "failed", error: message });
    services.io.setExitCode(1);
  } finally {
    line?.stop();
    if (json) services.displayer.printJson({ ok: checks.every(({ status }) => status !== "failed"), checks });
  }
}

export function createDoctorCommand(services: Services): Command {
  return new Command("doctor")
    .description(
      "Check the project's setup: that thunderjar.config.ts loads, that Docker has a login for the image store's registry, and, with a runtime, that it can pull from the image store: a tiny probe image is built and pushed locally, then pulled through the runtime.",
    )
    .addOption(jsonOption())
    .action(reportingConfigErrors(services, async (options: { json?: boolean }) => doctor(services, services.env.cwd, options.json)));
}
