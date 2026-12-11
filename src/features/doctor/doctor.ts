/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Session Id: session_01LCLeLhW7p3Zf3iMZbeL7t9
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

// `thunderjar doctor`: checks a project's setup, one check at a time, and stops at the first that fails.
import { loadProjectConfig } from "../../domain/config/projectConfig.ts";
import { findThunderjarRoot } from "../../domain/config/projectFiles.ts";
import { checkImageStore, ImageStoreLoginError } from "../../domain/imageStore.ts";
import type { WaitingLine } from "../../services/Displayer/Displayer.ts";
import { DockerBuildError, DockerPullError, DockerPushError, DockerUnavailableError } from "../../services/Docker/dockerCli.ts";
import { RunDataStoreError } from "../../services/RunDataStore/RunDataStore.ts";
import type { Services } from "../../services/Services.ts";
import { probeRuntime } from "./runtimeProbe.ts";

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

export type DoctorOptions = {
  /** Also print each check as JSON, `{ ok, checks }`, once they're done. */
  json?: boolean;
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
 * Checks the setup of the nearest `.thunderjar/` folder, in the folder it's run in or above it:
 * that its config loads, that a Postgres run data store can be reached and has its tables, that
 * Docker can be reached and has a login for the image store's registry, and, with a runtime, that a
 * probe image pushed to the image store can be pulled through the runtime.
 * Returns the exit code: 1, having said why, at the first check that fails. With `json`, prints
 * each check as JSON once it's done, the failed one with its error. Throws a ConfigError if the
 * config doesn't load.
 */
export async function doctor(
  { json = false }: DoctorOptions,
  deps: Pick<Services, "displayer" | "fs" | "moduleLoader" | "runDataStore" | "runDataStoreLocation" | "hostDocker" | "runtimeDocker" | "process" | "env" | "random">,
): Promise<number> {
  const { displayer } = deps;
  const root = await findThunderjarRoot(deps, deps.env.cwd);
  const { imageStore, runtime, runDataStore } = await loadProjectConfig(deps, root);
  const checks: DoctorCheck[] = [{ check: "config", status: "ok" }];
  displayer.print("Config ... ok");
  // The line that's waiting for how its check ends.
  let line: WaitingLine | undefined;
  // The check that's going, so a failure is put down to it.
  let current: DoctorCheck | undefined;
  try {
    // A SQLite file creates its own tables: only a Postgres database can be missing them.
    if (runDataStore.kind === "postgres") {
      const where = await deps.runDataStoreLocation();
      current = { check: "runDataStore", status: "ok", target: where };
      line = displayer.waitingLine(`Run data store, ${where} ... `);
      await deps.runDataStore.check();
      line.finish("ok");
      line = undefined;
      checks.push(current);
      current = undefined;
    }
    if (imageStore === null) {
      checks.push({ check: "imageStore", status: "none" });
      displayer.print("Image store ... none: images stay in the local Docker daemon");
    } else {
      current = { check: "imageStore", status: "ok", target: imageStore.repository };
      line = displayer.waitingLine(`Docker login for ${imageStore.repository} ... `);
      await checkImageStore(deps, imageStore);
      line.finish("ok");
      line = undefined;
      checks.push(current);
      current = undefined;
    }
    if (runtime === null || imageStore === null) {
      checks.push({ check: "runtime", status: "none" });
      displayer.print("Runtime ... none: containers run on the local Docker daemon");
      return 0;
    }
    current = { check: "runtime", status: "ok", target: runtime.command.join(" ") };
    displayer.print(`Runtime: \`${runtime.command.join(" ")}\``);
    await probeRuntime(
      imageStore,
      {
        onStep: (s, target) => {
          line = displayer.waitingLine(`  ${STEP_LABEL[s]} ${target} ... `);
        },
        onStepDone: () => {
          line?.finish("ok");
          line = undefined;
        },
      },
      deps,
    );
    checks.push(current);
    current = undefined;
    displayer.print("The runtime can run images from the image store.");
    return 0;
  } catch (error) {
    line?.fail();
    const message = failure(error);
    if (message === undefined) throw error;
    displayer.printError(message);
    if (current !== undefined) checks.push({ ...current, status: "failed", error: message });
    return 1;
  } finally {
    line?.stop();
    if (json) displayer.printJson({ ok: checks.every(({ status }) => status !== "failed"), checks });
  }
}
