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

// `capture install` and `capture uninstall`: writes the hook config each harness reads into the
// repository or, with --user, the user's home folder, and removes exactly that again.
import { repoRoot } from "../../domain/capture/git.ts";
import { addHooks, configPath, copilotHooks, DEFAULT_COMMAND, type Json, type Paths, removeHooks, type Scope } from "../../domain/capture/hookConfig.ts";
import { opencodePlugin } from "../../domain/capture/opencodePlugin.ts";
import { HARNESSES, type HarnessId } from "../../domain/capture/records.ts";
import type { Services } from "../../services/Services.ts";

export { DEFAULT_COMMAND, HARNESSES, type HarnessId };

type InstallDeps = Pick<Services, "env" | "fs" | "process" | "displayer">;

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

async function readJson(path: string, deps: Pick<Services, "fs">): Promise<Json> {
  return (await deps.fs.exists(path)) ? (JSON.parse(await deps.fs.readText(path)) as Json) : {};
}

/** Writes `harness`'s capture config to `path`. Running it again changes nothing. */
export async function writeConfig(harness: HarnessId, path: string, command: string, deps: Pick<Services, "fs">): Promise<void> {
  switch (harness) {
    case "claude-code":
      return deps.fs.write(path, json(addHooks(await readJson(path, deps), harness, command)));
    case "copilot":
      return deps.fs.write(path, json(copilotHooks(command)));
    case "opencode":
      return deps.fs.write(path, opencodePlugin(command));
  }
}

/** Removes what `writeConfig` wrote to `path`. Returns whether there was anything to remove. */
export async function removeConfig(harness: HarnessId, path: string, deps: Pick<Services, "fs">): Promise<boolean> {
  if (!(await deps.fs.exists(path))) return false;
  if (harness === "copilot" || harness === "opencode") {
    await deps.fs.remove(path);
    return true;
  }
  const before = await readJson(path, deps);
  const after = removeHooks(structuredClone(before), harness);
  if (Bun.deepEquals(before, after)) return false;
  // Settings with nothing left were made by install: remove the file rather than leave `{}`.
  if (Object.keys(after).length === 0) await deps.fs.remove(path);
  else await deps.fs.write(path, json(after));
  return true;
}

async function paths(deps: Pick<Services, "env" | "process">): Promise<Paths> {
  const { cwd, variables } = deps.env;
  return { root: await repoRoot(deps, cwd), home: variables.HOME ?? "~", variables };
}

/** Whether a file named `executable` is in a folder of PATH. */
async function onPath(executable: string, deps: Pick<Services, "env" | "fs">): Promise<boolean> {
  for (const folder of (deps.env.variables.PATH ?? "").split(":").filter(Boolean)) {
    if (await deps.fs.exists(`${folder}/${executable}`)) return true;
  }
  return false;
}

export type InstallOptions = { harnesses: HarnessId[]; user?: boolean; command: string };

/** Each harness's config file, or null, with the reason printed, when one can't be placed. */
async function configPaths(harnesses: HarnessId[], user: boolean | undefined, deps: InstallDeps): Promise<Map<HarnessId, string> | null> {
  const scope: Scope = user ? "user" : "project";
  const where = await paths(deps);
  try {
    return new Map(harnesses.map((harness) => [harness, configPath(harness, scope, where)]));
  } catch (error) {
    deps.displayer.printError(error instanceof Error ? error.message : String(error));
    return null;
  }
}

/** Turns capture on for `harnesses`, and says where each one's hooks went. Returns the exit code. */
export async function installCapture({ harnesses, user, command }: InstallOptions, deps: InstallDeps): Promise<number> {
  const files = await configPaths(harnesses, user, deps);
  if (files === null) return 1;
  for (const [harness, path] of files) {
    await writeConfig(harness, path, command, deps);
    deps.displayer.print(`${harness}: capture hooks in ${path}`);
  }
  if (command === DEFAULT_COMMAND && !(await onPath(command, deps))) {
    deps.displayer.printWarning("`thunderjar` isn't on PATH, and the hooks run it: install it globally with `bun add -g thunderjar`.");
  }
  return 0;
}

/** Turns capture off for `harnesses`: removes what `installCapture` wrote. Returns the exit code. */
export async function uninstallCapture({ harnesses, user }: Omit<InstallOptions, "command">, deps: InstallDeps): Promise<number> {
  const files = await configPaths(harnesses, user, deps);
  if (files === null) return 1;
  for (const [harness, path] of files) {
    deps.displayer.print((await removeConfig(harness, path, deps)) ? `${harness}: removed the capture hooks from ${path}` : `${harness}: no capture hooks in ${path}`);
  }
  return 0;
}
