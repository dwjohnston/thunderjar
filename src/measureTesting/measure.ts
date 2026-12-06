// `measure()`: takes a measurement against fixture files, on the host, for a project's own
// `bun test` tests of its measurements. It ships in the package, as `thunderjar/testing`: index.ts
// builds the services this takes.
import type { DeclaredMeasurement, MeasurementContext, Metric, Reply, ToolCall } from "../domain/declarations.ts";
import { scoreOf } from "../domain/scoreOf.ts";
import { type Instrument, instruments } from "../instruments/instruments.ts";
import type { Env } from "../services/Env/Env.ts";
import type { Fs } from "../services/Fs/Fs.ts";
import type { Process } from "../services/Process/Process.ts";
import type { Random } from "../services/Random/Random.ts";
import { resolvePath } from "../utils/paths.ts";

/**
 * The services `measure()` uses: files, commands, the folder and variables it was started with,
 * and randomness. As `Services` names them, each imported on its own so the published package
 * ships only these.
 */
export type MeasureDeps = { fs: Fs; process: Process; env: Env; random: Random };

export type MeasureOptions = {
  /** Workspace path → fixture file to put there. */
  files?: Record<string, string>;
  /** The agent's reply, for instruments that read it, e.g. `replyMatches`. Default: "". */
  reply?: string;
  /** The skills the agent invoked, for `skillInvoked`. Default: none. */
  skillsInvoked?: string[];
  /**
   * The tool calls the agent made, for `toolCalled` and `fileRead`, e.g.
   * `[{ tool: "Read", kind: "read", paths: ["AGENTS.md"] }]`. Relative paths are from the
   * workspace. Default: none.
   */
  toolCalls?: ToolCall[];
};

export type Measured<Name extends string> = {
  outcome: "measured" | "skipped" | "erroredWhileMeasuring";
  /** The instrument's value, when measured. */
  value?: unknown;
  /** Each metric's score, by name, as `show` and `compare` would read it. */
  metrics: Record<Name, number | boolean | undefined>;
};

/** A MeasurementContext over the folder `dir`: commands run in it with `sh`, files are read from it. */
function contextOver({ fs, process }: Pick<MeasureDeps, "fs" | "process">, dir: string, text: string, skills: string[], calls: ToolCall[]): MeasurementContext {
  const reply: Reply = { outcome: "collected", text };
  const at = (path: string) => (path.startsWith("/") ? path : `${dir}/${path}`);
  return {
    workdir: dir,
    harnessResult: "",
    reply,
    replies: [reply],
    skillsInvoked: async () => ({ outcome: "collected", skills }),
    toolCalls: async () => ({ outcome: "collected", calls }),
    async exec(command) {
      const { stdout, stderr, exitCode } = await process.run(["sh", "-c", command], { cwd: dir });
      return { stdout, stderr, exitCode };
    },
    readFile: (path) => fs.readText(at(path)),
    writeFile: (path, contents) => fs.write(at(path), contents),
    async readBundledFile(path) {
      throw new Error(`measure() isn't given the files that come with a measurement: can't read ${path}`);
    },
    glob: (pattern) => fs.glob(pattern, { cwd: dir, dot: true, onlyFiles: true }),
  };
}

/**
 * Takes `measurement` over a temporary workspace holding `options.files`, and scores each of its
 * metrics as a run would. The workspace is removed afterwards. Checks file content only: there is
 * no git state, and no Docker. A fixture's path is relative to the folder the tests were started in, unless absolute.
 */
export async function measureWith<Name extends string>(deps: MeasureDeps, measurement: DeclaredMeasurement<Name>, options: MeasureOptions = {}): Promise<Measured<Name>> {
  const { fs, process, env, random } = deps;
  const instrument = instruments[measurement.instrument] as Instrument<Record<string, string>, unknown>;
  if (instrument.bundledFiles?.length) {
    throw new Error(
      `measure() doesn't support ${measurement.instrument} yet: its ${instrument.bundledFiles.join(", ")} ${instrument.bundledFiles.length > 1 ? "are files" : "is a file"} relative to the measurement's file, which measure() isn't given`,
    );
  }
  const dir = `${env.variables.TMPDIR || "/tmp"}/thunderjar-measure-${random.uuid()}`;
  await fs.mkdir(dir);
  try {
    for (const [path, fixture] of Object.entries(options.files ?? {})) {
      const source = resolvePath(env.cwd, fixture);
      if (!(await fs.exists(source))) throw new Error(`fixture ${fixture} for ${path} doesn't exist`);
      await fs.write(`${dir}/${path}`, await fs.readBytes(source));
    }
    const result = await instrument.evaluate(measurement.config as Record<string, string>, contextOver(deps, dir, options.reply ?? "", options.skillsInvoked ?? [], options.toolCalls ?? []));
    const metrics: Record<string, number | boolean | undefined> = {};
    for (const [name, metric] of Object.entries(measurement.metrics as Record<string, Metric>)) {
      if (result.outcome !== "measured") {
        metrics[name] = undefined;
        continue;
      }
      const scored = scoreOf(instruments, measurement.instrument, metric, result.data);
      if ("failed" in scored) throw new Error(`metric ${name}: ${scored.failed}`);
      metrics[name] = "score" in scored ? scored.score : undefined;
    }
    return { outcome: result.outcome, ...(result.outcome === "measured" ? { value: result.data } : {}), metrics } as Measured<Name>;
  } finally {
    await process.run(["rm", "-rf", dir]);
  }
}
