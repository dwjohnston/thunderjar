import { type Paint, plain } from "../../utils/colour.ts";
import type { Displayer, LiveRows, OutputFormat, WaitingLine, WaitingLineOptions } from "./Displayer";

/**
 * A Displayer that writes nowhere. It records the mode it was set to and what was printed, so a
 * test of a command can check what it told its user without reading terminal output.
 */
export class FakeDisplayer implements Displayer {
  mode: OutputFormat = "interactive";
  /** Each line given to `print`, and each waiting line or live row as it ended. Nothing is coloured. */
  readonly printed: string[] = [];
  /** Everything given to `write`, joined. */
  written = "";
  /** Each value given to `printJson`. */
  readonly json: unknown[] = [];
  /** Each message given to `printError`, without `Error:`. */
  readonly errors: string[] = [];
  /** Each message given to `printWarning`, without `Warning:`. */
  readonly warnings: string[] = [];

  setMode(mode: OutputFormat): void {
    this.mode = mode;
  }

  start(): void {}

  stop(): void {}

  print(line: string): void {
    this.printed.push(line);
  }

  write(text: string): void {
    this.written += text;
  }

  printJson(value: unknown): void {
    this.json.push(value);
  }

  printError(message: string): void {
    this.errors.push(message);
  }

  printWarning(message: string): void {
    this.warnings.push(message);
  }

  paint(): Paint {
    return plain;
  }

  /** As on a pipe: the label and how it ended are one printed line, and a transient line is only what it's finished with. */
  waitingLine(label: string, { transient = false }: WaitingLineOptions = {}): WaitingLine {
    return {
      finish: (text) => void this.printed.push(transient ? text : `${label}${text}`),
      fail: () => void (transient || this.printed.push(`${label}failed`)),
      stop: () => {},
    };
  }

  /** Each row is printed once, as it is when it's done, or when the rows stop. Nothing counts up. */
  liveRows(): LiveRows {
    const going = new Set<{ text: string }>();
    const end = (row: { text: string }) => {
      if (going.delete(row)) this.printed.push(row.text);
    };
    return {
      add: (text) => {
        const row = { text };
        going.add(row);
        return {
          set: (next) => {
            row.text = next;
          },
          done: () => end(row),
        };
      },
      stop: () => [...going].forEach(end),
    };
  }
}
