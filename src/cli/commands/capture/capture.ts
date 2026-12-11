/*
 * 🤖 This file was created with AI
 *
 * Harness: Claude Code
 * Model: claude-opus-5-5
 * Session Id: c5299d71-1f4b-4472-9950-df42605e10cc
 *
 * Humans: add your notes here
 */

// `thunderjar capture`: record every coding-agent session in a repository as git refs, under
// refs/thunderjar/capture/<session>/ or, with THUNDERJAR_CAPTURE_STORE=branch, on the branch
// thunderjar/capture/<session>, to triage and replay as evals. `install` and `uninstall` turn it on and
// off for a harness, `list` shows the captures, `show` prints one, `push` shares them, and `import` copies branches into
// refs. `prompt` and `stop` are what the hooks run, left out of --help.
import type { Services } from "../../services.ts";
import { Command, Option } from "commander";
import { importCommand, listCommand, showCommand, transferCommand } from "../../../features/capture/commands.ts";
import { DEFAULT_COMMAND, HARNESSES, type HarnessId, installCapture, uninstallCapture } from "../../../features/capture/install.ts";
import { jsonOption } from "../../json.ts";
import { HOOKS, runHookCommand } from "./hook.ts";

const harnessOption = () => new Option("--harness <harness...>", "the harnesses, one or more").choices(HARNESSES).makeOptionMandatory();

function hookCommand(hook: (typeof HOOKS)[number], services: Services): Command {
  return new Command(hook)
    .description(`What a harness's ${hook} hook runs: reads the hook's JSON on stdin, prints nothing, and always exits 0.`)
    .addOption(new Option("--harness <harness>", "the harness running the hook").choices(HARNESSES).makeOptionMandatory())
    .action(async (options: { harness: HarnessId }) => runHookCommand(hook, options.harness, services));
}

export function createCaptureCommand(services: Services): Command {
  const capture = new Command("capture").description(
    "Record every coding-agent session in this repository as git refs under refs/thunderjar/capture/, for Claude Code, Copilot CLI and OpenCode: each prompt's starting code, and each turn's result. With THUNDERJAR_CAPTURE_STORE=branch, the default in Claude Code cloud sessions (CLAUDE_CODE_REMOTE=true), each session is a branch instead, thunderjar/capture/<session>, one commit per record, for remotes that take only branches.",
  );
  capture
    .command("install")
    .description("Turn capture on for harnesses: writes their hook config into this repository, or with --user into your home folder. Set THUNDERJAR_CAPTURE=0 to switch it off for a while.")
    .addOption(harnessOption())
    .option("--user", "for every repository: write the config into your home folder")
    .addOption(new Option("--command <command>", "how the hooks run thunderjar").default(DEFAULT_COMMAND))
    .action(async ({ harness, user, command }: { harness: HarnessId[]; user?: boolean; command: string }) =>
      services.io.setExitCode(await installCapture({ harnesses: harness, user, command }, services)),
    );
  capture
    .command("uninstall")
    .description("Turn capture off for harnesses: removes exactly what install added.")
    .addOption(harnessOption())
    .option("--user", "remove it from your home folder instead")
    .action(async ({ harness, user }: { harness: HarnessId[]; user?: boolean }) => services.io.setExitCode(await uninstallCapture({ harnesses: harness, user }, services)));
  capture
    .command("list")
    .description("List the captured sessions, from refs and branches alike, each with a verdict, to triage which would make good evals.")
    .addOption(jsonOption())
    .action(async (options: { json?: boolean }) => services.io.setExitCode(await listCommand(options, services)));
  capture
    .command("show")
    .description("Print one captured session's records, from whichever store holds it: a header, then each record as its subject and JSON. Leaves out the snapshot trees.")
    .argument("<session>", "the session ID, as `capture list` shows it")
    .addOption(jsonOption())
    .action(async (session: string, options: { json?: boolean }) => services.io.setExitCode(await showCommand(session, options, services)));
  capture
    .command("push")
    .description(
      "Push every capture to a remote, refs and branches alike. Captures are never moved, and capture branches only grow, so it never needs --force. `capture pull` fetches them.",
    )
    .argument("[remote]", "the remote", "origin")
    // Kept for scripts written before `capture pull`.
    .addOption(new Option("--fetch", "fetch the captures instead of pushing them: use `capture pull`").hideHelp())
    .option("--session <id>", "push only this session's capture")
    .option("--dry-run", "print the git command instead of running it")
    .action(async (remote: string, options: { fetch?: boolean; dryRun?: boolean; session?: string }) =>
      services.io.setExitCode(await transferCommand({ remote, fetch: options.fetch ?? false, dryRun: options.dryRun, session: options.session }, services)),
    );
  capture
    .command("pull")
    .description("Fetch every capture from a remote, refs and branches alike, e.g. ones pushed from another machine or a cloud session.")
    .argument("[remote]", "the remote", "origin")
    .option("--dry-run", "print the git command instead of running it")
    .action(async (remote: string, options: { dryRun?: boolean }) => services.io.setExitCode(await transferCommand({ remote, fetch: true, dryRun: options.dryRun }, services)));
  capture
    .command("import")
    .description(
      "Copy the captures on thunderjar/capture/<session> branches into refs/thunderjar/capture/<session>/, as the hooks write them by default. Skips refs that exist, so it can run again, and leaves the branches alone.",
    )
    .addOption(jsonOption())
    .action(async (options: { json?: boolean }) => services.io.setExitCode(await importCommand(options, services)));
  for (const hook of HOOKS) capture.addCommand(hookCommand(hook, services), { hidden: true });
  return capture;
}
