import { Command, Option } from "commander";
import pkg from "../../package.json" with { type: "json" };
import { createCaptureCommand } from "./commands/capture/capture.ts";
import { createCheckoutCommand } from "./commands/checkout/checkout.ts";
import { createDbCommand } from "./commands/db/db.ts";
import { createDoctorCommand } from "./commands/doctor/doctor.ts";
import { createExecutionsCommand } from "./commands/executions/executions.ts";
import { createGenerateCommand } from "./commands/generate/generate.ts";
import { createInitCommand } from "./commands/init/init.ts";
import { createPurgeCommand } from "./commands/purge/purge.ts";
import { createRemeasureCommand } from "./commands/remeasure/remeasure.ts";
import { createRescoreCommand } from "./commands/rescore/rescore.ts";
import { createRunCommand } from "./commands/run/run.ts";
import type { Services } from "./services.ts";
import { createShowCommand } from "./commands/show/show.ts";
import { createViewCommand } from "./commands/view/view.ts";
import { ConfigError } from "../domain/config/problems.ts";
import { findThunderjarRoot } from "../domain/config/projectFiles.ts";
import { configureLog, DEFAULT_LOG_LEVEL, LOG_LEVELS, type LogLevel, moduleLogger } from "../log/logger.ts";
import { resolvePath } from "../utils/paths.ts";

const log = moduleLogger("cli");
import { styles } from "../utils/colour.ts";

// Colour for `--help`. Commander strips it again when its output shouldn't be coloured: not a
// terminal, or NO_COLOR set.
const paint = styles(true);
/**
 * `[options]` green and each argument yellow, e.g. `<test case>`. Commander's own styling splits
 * text on spaces, so would colour `case>` as a command.
 */
const styleArguments = (text: string) =>
  text.replace(/\[options\]|<[^>]*>|\[[^\]]*\]/g, (match) => (match === "[options]" ? paint.green(match) : paint.yellow(match)));
/** A command's name cyan, then its arguments, e.g. `run [options] <test case>`. */
function styleCommand(text: string): string {
  const start = text.search(/[[<]/);
  if (start === -1) return paint.cyan(text);
  const name = text.slice(0, start).trimEnd();
  return `${name === "" ? "" : `${paint.cyan(name)} `}${styleArguments(text.slice(start))}`;
}
const HELP_STYLES = {
  styleTitle: paint.bold,
  styleCommandText: paint.cyan,
  styleUsage: (usage: string) => styleCommand(usage),
  styleSubcommandTerm: (term: string) => styleCommand(term),
  styleOptionTerm: paint.green,
  styleArgumentTerm: paint.yellow,
};

type LogOptions = { logFile?: string; logLevel?: LogLevel; verbose?: boolean };

/**
 * Where `command`'s diagnostic log goes: `--log-file`, or a new file in `.thunderjar/logs/`,
 * named for when it started and the command, e.g. `2026-11-11T06-07-11.679Z-run.log`. Outside a
 * project, e.g. before `init`, there's no log without `--log-file`.
 */
export async function logFile({ env, clock, fs }: Pick<Services, "env" | "clock" | "fs">, { logFile }: LogOptions, command: string): Promise<string | undefined> {
  const { cwd } = env;
  // An empty THUNDERJAR_LOG_FILE is no file.
  if (logFile) return resolvePath(cwd, logFile);
  try {
    const root = await findThunderjarRoot({ fs }, cwd);
    return `${root}/logs/${new Date(clock.now()).toISOString().replaceAll(":", "-")}-${command}.log`;
  } catch (error) {
    if (error instanceof ConfigError) return undefined;
    throw error;
  }
}

export function createProgram(services: Services): Command {
  const program = new Command()
    .name("thunderjar")
    .description(pkg.description)
    .version(pkg.version)
    .addOption(new Option("--log-file <path>", "where to write the diagnostic log, instead of .thunderjar/logs/").env("THUNDERJAR_LOG_FILE"))
    .addOption(new Option("--log-level <level>", "how much goes in the diagnostic log").choices(LOG_LEVELS).env("THUNDERJAR_LOG_LEVEL"))
    .addOption(new Option("-v, --verbose", "log at the debug level: --log-level debug").conflicts("logLevel"))
    .hook("preAction", async (program, command) => {
      // A capture hook runs twice a turn, in any repository: it logs to capture.log, never a log file of its own.
      if (command.parent?.name() === "capture" && (command.name() === "prompt" || command.name() === "stop")) return;
      // With --json, stdout is the JSON alone, so everything else a command writes goes to stderr.
      if (command.opts<{ json?: boolean }>().json) services.displayer.setMode("json");
      const options = program.opts<LogOptions>();
      const path = await logFile(services, options, command.name());
      if (path === undefined) return;
      configureLog({ path, level: options.verbose ? "debug" : (options.logLevel ?? DEFAULT_LOG_LEVEL) });
      log.debug({ command: command.name(), args: command.args, options: command.opts(), version: pkg.version, cwd: services.env.cwd }, "command started");
    })
    .addCommand(createInitCommand(services))
    .addCommand(createGenerateCommand(services))
    .addCommand(createRunCommand(services))
    .addCommand(createDoctorCommand(services))
    .addCommand(createDbCommand(services))
    .addCommand(createExecutionsCommand(services))
    .addCommand(createShowCommand(services))
    .addCommand(createViewCommand(services))
    .addCommand(createRemeasureCommand(services))
    .addCommand(createRescoreCommand(services))
    .addCommand(createCheckoutCommand(services))
    .addCommand(createPurgeCommand(services))
    .addCommand(createCaptureCommand(services));
  // Commands made on their own and added don't inherit the program's help settings.
  for (const command of [program, ...program.commands, ...program.commands.flatMap((c) => c.commands)]) command.configureHelp(HELP_STYLES);
  return program;
}
