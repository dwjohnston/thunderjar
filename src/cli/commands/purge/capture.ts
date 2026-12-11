/*
 * 🤖 This file was created with AI
 *
 * Harness: Claude Code
 * Model: claude-opus-5-5
 * Session Id: session_01LCLeLiw2YB851n82Y1sd8t
 *
 * Humans: add your notes here
 */

// `thunderjar purge capture`: deletes captured sessions, in both stores, refs/thunderjar/capture/<session>/*
// and the thunderjar/capture/<session> branches. Says what it would delete, and asks first.
import { Command, Option } from "commander";
import { PURGE_FROM } from "../../../features/purge/captures.ts";
import { purgeCapture, type PurgeCaptureOptions, VERDICTS } from "../../../features/purge/purgeCapture.ts";
import { jsonOption } from "../../json.ts";
import type { Services } from "../../services.ts";
import { olderThanOption } from "./age.ts";

export function createPurgeCaptureCommand(services: Services): Command {
  return new Command("capture")
    .description("Delete captured sessions, from both stores: refs/thunderjar/capture/<session>/* and the thunderjar/capture/<session> branches. Says what it would delete, and asks first.")
    .argument("[sessions...]", "the full IDs of the sessions to delete, as `capture list` shows them")
    .addOption(olderThanOption("sessions"))
    .option("--all", "every captured session")
    .addOption(new Option("--verdict <verdict>", "only sessions with this verdict, as `capture list` shows it").choices(VERDICTS))
    .addOption(new Option("--from <place>", "where from: this repository, the remote, or both").choices(PURGE_FROM).default("local"))
    .option("--remote <name>", "the remote, with --from remote or all", "origin")
    .option("-y, --yes", "don't ask first")
    .option("--dry-run", "only say what would be deleted")
    .addOption(jsonOption())
    .action(async (sessions: string[], options: PurgeCaptureOptions) => {
      services.io.setExitCode(await purgeCapture(sessions, options, services));
    });
}
