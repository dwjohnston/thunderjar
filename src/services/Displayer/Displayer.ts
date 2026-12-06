import type { Clock, TimerHandle } from "../Clock/Clock";
import type { Output } from "../Io/Io";
import type { ApplicationStateService, RunState, RunStatus } from "../ApplicationState/ApplicationState";
import type { Env } from "../Env/Env";
import type { Paint } from "../../utils/colour.ts";
import { painter } from "./colour.ts";
import { type LiveRows, liveRows } from "./liveRows.ts";
import { everySecond, type WaitingLine, type WaitingLineOptions, waitingLine } from "./waitingLine.ts";

export type { LiveRow, LiveRows } from "./liveRows.ts";
export type { WaitingLine, WaitingLineOptions } from "./waitingLine.ts";

/**
 * How a command shows its results. Interactive: text on stdout, the run state as frames redrawn
 * each second. JSON, for `--json`: stdout holds the JSON alone, and text goes to stderr.
 */
export type OutputFormat = "interactive" | "json";

/**
 * Everything a command shows its user: its text and JSON, its errors and warnings, and the run
 * state. Not the diagnostic log, which is src/log/logger.ts and goes to a file.
 */
export interface Displayer {
  /** Interactive by default. Set it before `start`, and before anything is printed. */
  setMode(mode: OutputFormat): void;
  /** Writes `line` and a newline on stdout, or on stderr in JSON mode. */
  print(line: string): void;
  /** Writes `text` as it is, with no newline, where `print` writes: e.g. a question to answer on the same line. */
  write(text: string): void;
  /** Writes `value` on stdout as indented JSON. */
  printJson(value: unknown): void;
  /** Writes `message` to stderr after `Error:`, which is bold red on a terminal. */
  printError(message: string): void;
  /** Writes `message` to stderr after `Warning:`, which is yellow on a terminal. */
  printWarning(message: string): void;
  /** Styles for what `print` writes: they colour text only if it goes to a terminal that takes colour. */
  paint(): Paint;
  /**
   * Writes `label`, e.g. `Building <image> ... `, where `print` writes, and, on a terminal, counts
   * how long it has waited after it until it's finished.
   */
  waitingLine(label: string, options?: WaitingLineOptions): WaitingLine;
  /** Lines redrawn in place where `print` writes, each counting how long its step has taken. Only for a terminal. */
  liveRows(): LiveRows;
  /** Interactive: polls the state each second and draws a frame. JSON: says on stderr where the logs are. */
  start(): void;
  /**
   * Interactive: stops polling and draws a final frame. JSON: writes the final `RunState`, serialised
   * as JSON, to stdout. With `--dry-run` that state is the manifest alone, under `manifest`.
   * Whether the JSON should instead be the `RunRecord[]` or a dedicated result shape is still open.
   */
  stop(): void;
}

export type DisplayerDeps<M> = {
  state: ApplicationStateService<M>;
  clock: Clock;
  stdout: Output;
  stderr: Output;
  logPath: string | undefined;
  /** The environment variables, for NO_COLOR, FORCE_COLOR and TERM. None by default. */
  variables?: Env["variables"];
  /** One line for the manifest. Its indented JSON by default. */
  describeManifest?: (manifest: M) => string;
  /**
   * Draws a frame, in place of `renderState`. A frame is "", or ends with a newline. `final` is
   * whether it's the last one: one redrawn in place mustn't wrap, or the next would be drawn too low.
   */
  render?: (state: RunState<M>, now: number, final: boolean) => string;
};

const POLL_MS = 1000;

/** Lifecycle order, so the counts read left to right as runs move on. */
const STATUS_ORDER: readonly RunStatus[] = ["queued", "running", "committing", "committed", "uploading", "uploaded", "crashed", "timedOut"];

/**
 * One frame of the state, ending in a newline. Pure. `now` (epoch ms) is unused for now; it's there
 * so a frame can show elapsed time without the signature changing.
 */
export function renderState<M>(state: RunState<M>, _now: number, describeManifest?: (manifest: M) => string): string {
  const lines: string[] = [];
  if (state.manifest !== undefined) {
    if (describeManifest) lines.push(`Manifest: ${describeManifest(state.manifest)}`);
    else lines.push("Manifest:", ...JSON.stringify(state.manifest, null, 2).split("\n").map((line) => `  ${line}`));
  }
  const counts = new Map<RunStatus, number>();
  for (const { status } of Object.values(state.runs)) counts.set(status, (counts.get(status) ?? 0) + 1);
  const runs = STATUS_ORDER.filter((status) => counts.has(status)).map((status) => `${counts.get(status)} ${status}`);
  lines.push(`Runs: ${runs.length > 0 ? runs.join(", ") : "none"}`);
  const images = Object.entries(state.images);
  if (images.length > 0) lines.push("Images:", ...images.map(([reference, status]) => `  ${reference}  ${status}`));
  if (state.uploadBacklog > 0) lines.push(`Upload backlog: ${state.uploadBacklog}`);
  return `${lines.join("\n")}\n`;
}

export function createDisplayerService<M>(deps: DisplayerDeps<M>): Displayer {
  const { state, clock, stdout, stderr, logPath, describeManifest, render, variables = {} } = deps;
  let mode: OutputFormat = "interactive";
  let timer: TimerHandle | undefined;
  let drawnLines = 0;

  const draw = (final = false) => {
    const frame = render ? render(state.get().run, clock.now(), final) : renderState(state.get().run, clock.now(), describeManifest);
    // On a terminal, move up over the last frame and clear to the end before drawing the next.
    stdout.write(drawnLines > 0 ? `\x1b[${drawnLines}A\x1b[0J${frame}` : frame);
    drawnLines = frame.split("\n").length - 1;
  };

  const poll = () => {
    timer = clock.setTimeout(() => {
      draw();
      poll();
    }, POLL_MS);
  };

  /** Where a command's text goes: stdout, or stderr in JSON mode, so stdout holds only the JSON. */
  const text = () => (mode === "json" ? stderr : stdout);
  const lineDeps = () => ({ out: text(), ticker: everySecond(clock), now: () => clock.now(), paint: painter(text(), variables) });

  return {
    setMode(next) {
      mode = next;
    },
    print: (line) => text().write(`${line}\n`),
    write: (written) => text().write(written),
    printJson: (value) => stdout.write(`${JSON.stringify(value, null, 2)}\n`),
    printError: (message) => stderr.write(`${painter(stderr, variables).error("Error:")} ${message}\n`),
    printWarning: (message) => stderr.write(`${painter(stderr, variables).yellow("Warning:")} ${message}\n`),
    paint: () => painter(text(), variables),
    waitingLine: (label, options) => waitingLine(lineDeps(), label, options),
    liveRows: () => liveRows(lineDeps()),
    start() {
      if (mode === "json") {
        if (logPath !== undefined) stderr.write(`Logs: ${logPath}\n`);
      } else if (stdout.isTTY) {
        poll();
      }
    },
    stop() {
      clock.clearTimeout(timer);
      timer = undefined;
      if (mode === "json") stdout.write(`${JSON.stringify(state.get().run, null, 2)}\n`);
      else draw(true);
    },
  };
}
