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

// The hook config each harness reads, as `capture install` writes it: where the file is, and what goes
// in it. Claude Code's is merged into a JSON file that holds other settings too; Copilot CLI's and
// OpenCode's are files of their own.
import type { HarnessId } from "./records.ts";
import type { Variables } from "./settings.ts";

export type Scope = "project" | "user";

/** The command a hook runs, before `capture prompt|stop --harness <x>`: `thunderjar`, unless --command says otherwise. */
export const DEFAULT_COMMAND = "thunderjar";

/** Each hook event a harness names, the capture hook it runs, and how long it may take, in seconds. */
const EVENTS = [
  { event: "UserPromptSubmit", hook: "prompt", timeout: 60 },
  { event: "Stop", hook: "stop", timeout: 120 },
] as const;

export function hookCommand(command: string, hook: "prompt" | "stop", harness: HarnessId): string {
  return `${command} capture ${hook} --harness ${harness}`;
}

/** Whether `command` is a capture hook for `harness`, whatever runs thunderjar. */
const isCaptureHook = (command: unknown, harness: HarnessId) =>
  typeof command === "string" && new RegExp(` capture (prompt|stop) --harness ${harness}$`).test(command);

/** The repository, or null outside one, the user's home folder, and the environment variables. */
export type Paths = { root: string | null; home: string; variables: Variables };

/** The file `capture install` writes for `harness`. Throws for the project's, outside a repository. */
export function configPath(harness: HarnessId, scope: Scope, { root, home, variables }: Paths): string {
  if (scope === "project" && root === null) throw new Error("capture records sessions in a git repository: run this inside one, or use --user");
  const base = scope === "project" ? root! : home;
  switch (harness) {
    case "claude-code":
      return scope === "project" ? `${base}/.claude/settings.local.json` : `${home}/.claude/settings.json`;
    case "copilot":
      return scope === "project" ? `${base}/.github/hooks/thunderjar-capture.json` : `${variables.COPILOT_HOME || `${home}/.copilot`}/hooks/thunderjar-capture.json`;
    case "opencode":
      return scope === "project"
        ? `${base}/.opencode/plugins/thunderjar-capture.ts`
        : `${variables.XDG_CONFIG_HOME || `${home}/.config`}/opencode/plugins/thunderjar-capture.ts`;
  }
}

export type Json = Record<string, unknown>;
type HookGroup = { matcher?: string; hooks?: { type?: string; command?: unknown }[] };

/** Adds the capture hooks to Claude Code's settings, unless they're there already. */
export function addHooks(settings: Json, harness: HarnessId, command: string): Json {
  const hooks = (settings.hooks ??= {}) as Record<string, HookGroup[]>;
  for (const { event, hook, timeout } of EVENTS) {
    const groups = (hooks[event] ??= []);
    if (groups.some((group) => group.hooks?.some((h) => isCaptureHook(h.command, harness)))) continue;
    groups.push({ hooks: [{ type: "command", command: hookCommand(command, hook, harness), timeout } as never] });
  }
  return settings;
}

/** Takes the capture hooks out of Claude Code's settings, and whatever is left empty by that. */
export function removeHooks(settings: Json, harness: HarnessId): Json {
  const hooks = settings.hooks as Record<string, HookGroup[]> | undefined;
  if (!hooks) return settings;
  for (const { event } of EVENTS) {
    const groups = hooks[event];
    if (!groups) continue;
    const kept = groups
      .map((group) => {
        if (!group.hooks?.some((h) => isCaptureHook(h.command, harness))) return group;
        const rest = group.hooks.filter((h) => !isCaptureHook(h.command, harness));
        return rest.length === 0 ? null : { ...group, hooks: rest };
      })
      .filter((group) => group !== null);
    if (kept.length === 0) delete hooks[event];
    else hooks[event] = kept;
  }
  if (Object.keys(hooks).length === 0) delete settings.hooks;
  return settings;
}

/** Copilot CLI's hook file: PascalCase event names, so it passes the same snake_case input as Claude Code. */
export function copilotHooks(command: string): Json {
  return {
    version: 1,
    hooks: Object.fromEntries(EVENTS.map(({ event, hook, timeout }) => [event, [{ type: "command", bash: hookCommand(command, hook, "copilot"), timeoutSec: timeout }]])),
  };
}
