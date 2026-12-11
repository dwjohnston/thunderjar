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

import { describe, expect, test } from "bun:test";
import { configPath } from "../../domain/capture/hookConfig.ts";
import { OPENCODE_VERSION } from "../../domain/capture/opencodePlugin.ts";
import { type Fakes, fakes, REPO } from "./captureTestSupport.ts";
import { HARNESSES, installCapture, uninstallCapture } from "./install.ts";

const HOME = "/home/sam";
/** A repository, and a home folder with `thunderjar` on PATH. */
const installed = (variables: Record<string, string> = {}) => fakes({ HOME, PATH: "/usr/bin:/opt/tools", ...variables }, { "/opt/tools/thunderjar": "" });

const projectPath = (harness: (typeof HARNESSES)[number]) => configPath(harness, "project", { root: REPO, home: HOME, variables: {} });
const readJson = async ({ deps }: Fakes, path: string) => JSON.parse(await deps.fs.readText(path));

describe("installCapture", () => {
  test("writes each harness's config, says where, and a second install changes nothing", async () => {
    const f = installed();
    expect(await installCapture({ harnesses: [...HARNESSES], command: "tj" }, f.deps)).toBe(0);

    expect(f.deps.displayer.printed).toEqual([
      "claude-code: capture hooks in /repo/.claude/settings.local.json",
      "copilot: capture hooks in /repo/.github/hooks/thunderjar-capture.json",
      "opencode: capture hooks in /repo/.opencode/plugins/thunderjar-capture.ts",
    ]);
    const claude = await readJson(f, projectPath("claude-code"));
    expect(claude.hooks.UserPromptSubmit[0].hooks[0]).toEqual({ type: "command", command: "tj capture prompt --harness claude-code", timeout: 60 });
    expect(claude.hooks.Stop[0].hooks[0]).toEqual({ type: "command", command: "tj capture stop --harness claude-code", timeout: 120 });
    expect(await readJson(f, projectPath("copilot"))).toEqual({
      version: 1,
      hooks: {
        UserPromptSubmit: [{ type: "command", bash: "tj capture prompt --harness copilot", timeoutSec: 60 }],
        Stop: [{ type: "command", bash: "tj capture stop --harness copilot", timeoutSec: 120 }],
      },
    });
    const opencode = await f.deps.fs.readText(projectPath("opencode"));
    expect(opencode).toContain('const COMMAND = "tj";');
    expect(opencode).toContain(`OpenCode ${OPENCODE_VERSION}`);

    const read = () => Promise.all(HARNESSES.map((harness) => f.deps.fs.readText(projectPath(harness))));
    const files = await read();
    await installCapture({ harnesses: [...HARNESSES], command: "tj" }, f.deps);
    expect(await read()).toEqual(files);
  });

  test("merges into existing settings, and uninstall restores them", async () => {
    const f = installed();
    const original = {
      permissions: { allow: ["Bash(ls)"] },
      hooks: { Stop: [{ hooks: [{ type: "command", command: "echo done" }] }], PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "x" }] }] },
    };
    await f.deps.fs.write(projectPath("claude-code"), JSON.stringify(original));

    await installCapture({ harnesses: [...HARNESSES], command: "thunderjar" }, f.deps);
    const merged = await readJson(f, projectPath("claude-code"));
    expect(merged.permissions).toEqual(original.permissions);
    expect(merged.hooks.Stop).toHaveLength(2);
    expect(merged.hooks.PreToolUse).toEqual(original.hooks.PreToolUse);

    f.deps.displayer.printed.length = 0;
    expect(await uninstallCapture({ harnesses: [...HARNESSES] }, f.deps)).toBe(0);
    expect(await readJson(f, projectPath("claude-code"))).toEqual(original);
    for (const harness of ["copilot", "opencode"] as const) expect(await f.deps.fs.exists(projectPath(harness))).toBe(false);
    expect(f.deps.displayer.printed).toEqual(HARNESSES.map((harness) => `${harness}: removed the capture hooks from ${projectPath(harness)}`));
  });

  test("--user writes into the home folder, or where the harness's own variable says", async () => {
    const f = installed({ COPILOT_HOME: "/elsewhere/copilot", XDG_CONFIG_HOME: "/elsewhere/config" });
    await installCapture({ harnesses: [...HARNESSES], user: true, command: "thunderjar" }, f.deps);

    expect(await f.deps.fs.exists(`${HOME}/.claude/settings.json`)).toBe(true);
    expect(await f.deps.fs.exists("/elsewhere/copilot/hooks/thunderjar-capture.json")).toBe(true);
    expect(await f.deps.fs.exists("/elsewhere/config/opencode/plugins/thunderjar-capture.ts")).toBe(true);
    expect(await f.deps.fs.exists(projectPath("claude-code"))).toBe(false);
  });

  test("warns when thunderjar isn't on PATH, and the hooks run it", async () => {
    const missing = installed({ PATH: "/usr/bin" });
    expect(await installCapture({ harnesses: ["opencode"], command: "thunderjar" }, missing.deps)).toBe(0);
    expect(missing.deps.displayer.warnings).toEqual(["`thunderjar` isn't on PATH, and the hooks run it: install it globally with `bun add -g thunderjar`."]);

    const found = installed();
    await installCapture({ harnesses: ["opencode"], command: "thunderjar" }, found.deps);
    expect(found.deps.displayer.warnings).toEqual([]);

    // Another command is the user's own business.
    const custom = installed({ PATH: "/usr/bin" });
    await installCapture({ harnesses: ["opencode"], command: "bunx thunderjar" }, custom.deps);
    expect(custom.deps.displayer.warnings).toEqual([]);
  });

  test("outside a repository: the project's config has nowhere to go, and --user still works", async () => {
    const f = installed();
    f.deps.env.cwd = "/elsewhere";
    expect(await installCapture({ harnesses: ["claude-code"], command: "thunderjar" }, f.deps)).toBe(1);
    expect(f.deps.displayer.errors).toEqual(["capture records sessions in a git repository: run this inside one, or use --user"]);
    expect(f.deps.displayer.printed).toEqual([]);

    expect(await installCapture({ harnesses: ["claude-code"], user: true, command: "thunderjar" }, f.deps)).toBe(0);
    expect(await f.deps.fs.exists(`${HOME}/.claude/settings.json`)).toBe(true);
  });
});

describe("uninstallCapture", () => {
  test("says so when there are no capture hooks, and leaves other settings alone", async () => {
    const f = installed();
    const settings = JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command: "echo done" }] }] } });
    await f.deps.fs.write(projectPath("claude-code"), settings);

    expect(await uninstallCapture({ harnesses: ["claude-code", "copilot"] }, f.deps)).toBe(0);
    expect(f.deps.displayer.printed).toEqual([
      "claude-code: no capture hooks in /repo/.claude/settings.local.json",
      "copilot: no capture hooks in /repo/.github/hooks/thunderjar-capture.json",
    ]);
    expect(await f.deps.fs.readText(projectPath("claude-code"))).toBe(settings);
  });

  test("removes a settings file that install made, rather than leave it empty", async () => {
    const f = installed();
    await installCapture({ harnesses: ["claude-code"], command: "thunderjar" }, f.deps);
    await uninstallCapture({ harnesses: ["claude-code"] }, f.deps);
    expect(await f.deps.fs.exists(projectPath("claude-code"))).toBe(false);
  });

  test("removes only its own harness's hooks from settings both share", async () => {
    const f = installed();
    // Copilot CLI reads Claude Code's settings too, so a hook for it may be in the same file.
    const other = { hooks: [{ type: "command", command: "thunderjar capture stop --harness copilot" }] };
    await f.deps.fs.write(projectPath("claude-code"), JSON.stringify({ hooks: { Stop: [other] } }));
    await installCapture({ harnesses: ["claude-code"], command: "thunderjar" }, f.deps);
    await uninstallCapture({ harnesses: ["claude-code"] }, f.deps);
    expect(await readJson(f, projectPath("claude-code"))).toEqual({ hooks: { Stop: [other] } });
  });
});
