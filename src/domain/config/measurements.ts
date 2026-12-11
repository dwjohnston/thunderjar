// Loads a task's measurements, `tasks/<task>/measurements/*.ts`, and checks each against its
// instrument. A file whose name has a further dot, such as `isPrime.test.ts`, is a file
// that comes with a measurement, not a measurement.
import { CryptoHasher } from "bun";
import type { MeasurementDeclaration, Stat } from "../declarations.ts";
import { isStat, type ScoreKind, STATS } from "../stats.ts";
import { loadDeclaration, type ProjectDeps } from "./declarationFile.ts";
import { type Problem, problemsError } from "./problems.ts";
import { existsIn, tsFilesIn } from "./projectFiles.ts";
import { FOLDER, PARAMETERS } from "./projectLayout.ts";

/** One of a task's measurements, named by its file: `isPrimeTsExists.ts` is `isPrimeTsExists`. */
export type Measurement = {
  name: string;
  declaration: MeasurementDeclaration;
  /**
   * The declaration's config, with each file its instrument brings, like a `bunTestFile`
   * test, as an absolute path on the host.
   */
  config: Record<string, string | string[]>;
  /**
   * Of its instrument, the version of that instrument's value, its config and the files its
   * instrument brings; not of its name or its metrics, which are read from its measures when
   * results are read.
   */
  contentHash: string;
  /**
   * The text of each file its instrument brings, by that absolute path, as it was when
   * `contentHash` was taken: what the instrument's `ctx.readBundledFile` gives. Absent if it brings none.
   */
  bundledFiles?: Record<string, string>;
};

/** What loading a measurement takes of its instrument: the parts of an Instrument that check and hash it. */
export type InstrumentChecks = {
  /** The version of the shape of its value, covered by a measurement's content hash. */
  version: number | string;
  /** The problems with a config, as `[field, message]` pairs. */
  checkConfig(config: unknown): [field: string, message: string][];
  /** The config fields whose values are files that come with the measurement. */
  bundledFiles?: readonly string[];
  /** The kind of score a metric without a `score` of its own reads. */
  defaultScore?: { kind: ScoreKind };
};

/** Every instrument a measurement can name, by that name: src/instruments' `instruments`. */
export type InstrumentRegistry = Readonly<Record<string, InstrumentChecks>>;

const show = (value: unknown) => JSON.stringify(value) ?? String(value);

const sha256 = (data: string | Uint8Array) => new CryptoHasher("sha256").update(data).digest("hex");

/**
 * A measurement's hash: of its instrument, that instrument's version, its config, and the hashes of
 * the files its instrument brings, by config key. What decides its measures' data.
 */
export const measurementHash = (parts: { instrument: string; version: number | string; config: unknown; files: Record<string, string | string[]> }) =>
  sha256(JSON.stringify({ instrument: parts.instrument, version: parts.version, config: parts.config, files: parts.files }));

/** `path`, a `/`-separated path, with its `.` and `..` segments resolved. */
function normalize(path: string): string {
  const segments: string[] = [];
  for (const segment of path.split("/")) {
    if (segment === "..") segments.pop();
    else if (segment !== "." && segment !== "") segments.push(segment);
  }
  return `${path.startsWith("/") ? "/" : ""}${segments.join("/")}`;
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

/**
 * Adds a problem for each way `declaration`'s metrics are wrong: none, a leftover `aggregate`, a
 * name that isn't an identifier, an unknown `stat` or `better`, a `score` that isn't a function,
 * or none where the instrument has no default score. Where a metric reads the default score, its
 * `stat` must also combine that kind of score: the type checker's check, for files it hasn't seen.
 */
function checkMetrics(declaration: Record<string, unknown>, instrument: string, defaultScore: InstrumentChecks["defaultScore"], problem: (field: string, message: string) => void) {
  const { metrics } = declaration;
  if (Object.hasOwn(declaration, "aggregate")) {
    problem("aggregate", `is no longer supported: use metrics, e.g. metrics: { passes: { stat: "rate" } }`);
  }
  if (typeof metrics !== "object" || metrics === null || Array.isArray(metrics)) {
    if (!Object.hasOwn(declaration, "aggregate") || metrics !== undefined) problem("metrics", `must be an object of metrics by name, got ${show(metrics)}`);
    return;
  }
  const entries = Object.entries(metrics);
  if (entries.length === 0) problem("metrics", "must have at least one metric");
  for (const [name, metric] of entries) {
    const field = `metrics.${name}`;
    if (!IDENTIFIER.test(name)) problem(field, `${show(name)} is not a metric name: use an identifier, e.g. passRate`);
    if (typeof metric !== "object" || metric === null) {
      problem(field, `must be a metric, { stat, score?, better? }, got ${show(metric)}`);
      continue;
    }
    const { stat, score, better } = metric as Record<string, unknown>;
    if (!isStat(stat)) problem(`${field}.stat`, `${show(stat)} is not a statistic. Use one of: ${Object.keys(STATS).join(", ")}`);
    if (better !== undefined && better !== "higher" && better !== "lower") problem(`${field}.better`, `must be "higher" or "lower", got ${show(better)}`);
    if (score !== undefined && typeof score !== "function") problem(`${field}.score`, `must be a function of ${instrument}'s value, got ${show(score)}`);
    if (score === undefined) {
      if (!defaultScore) problem(`${field}.score`, `is required: ${instrument} has no default score`);
      else if (isStat(stat) && STATS[stat] !== defaultScore.kind) {
        const fits = Object.keys(STATS).filter((s) => STATS[s as Stat] === defaultScore.kind);
        problem(`${field}.stat`, `${show(stat)} doesn't combine ${instrument}'s default score, a ${defaultScore.kind}. Use one of: ${fits.join(", ")}, or give the metric a score`);
      }
    }
  }
}

/**
 * Loads and checks every measurement of `task`, each against its instrument in `instruments`, sorted by name, adding a problem for each that's
 * wrong, and leaving it out. A task without a `measurements/` folder has none.
 */
export async function checkMeasurements(deps: ProjectDeps, instruments: InstrumentRegistry, root: string, task: string, problems: Problem[]): Promise<Measurement[]> {
  const dir = `${PARAMETERS}/tasks/${task}/measurements`;
  const measurements: Measurement[] = [];
  for (const name of (await tsFilesIn(deps, root, dir)).filter((name) => !name.includes("."))) {
    const file = `${dir}/${name}.ts`;
    const problem = (field: string, message: string) => problems.push({ file, field, message });
    const declaration = (await loadDeclaration(deps, root, file, "declareMeasurement", problems)) as Record<string, unknown> | undefined;
    if (!declaration) continue;

    const { instrument, config } = declaration;
    const checks = typeof instrument === "string" && Object.hasOwn(instruments, instrument) ? instruments[instrument] : undefined;
    if (typeof instrument !== "string" || checks === undefined) {
      problem("instrument", `${show(instrument)} is not a known instrument. Known instruments: ${Object.keys(instruments).join(", ")}`);
      continue;
    }
    const before = problems.length;
    const { checkConfig, bundledFiles = [] } = checks;
    const configProblems = checkConfig(config);
    for (const [field, message] of configProblems) problem(field, message);

    const fields = { ...(config as Record<string, string | string[]>) };
    const files: Record<string, string | string[]> = {};
    const bundled: Record<string, string> = {};
    if (configProblems.length === 0) {
      // A bundled field is one path or a list of them, and an optional one may be absent.
      const bundle = async (key: string, relative: string) => {
        const path = normalize(`${dir}/${relative}`);
        if (!(await existsIn(deps, root, path))) {
          problem(`config.${key}`, `${show(relative)} has no matching ${FOLDER}/${path}`);
          return undefined;
        }
        const bytes = await deps.fs.readBytes(`${root}/${path}`);
        bundled[`${root}/${path}`] = new TextDecoder().decode(bytes);
        return { path: `${root}/${path}`, hash: sha256(bytes) };
      };
      for (const key of bundledFiles) {
        const value = fields[key] as string | string[] | undefined;
        if (value === undefined) continue;
        if (typeof value === "string") {
          const found = await bundle(key, value);
          if (!found) continue;
          fields[key] = found.path;
          files[key] = found.hash;
          continue;
        }
        const found = await Promise.all(value.map((relative) => bundle(key, relative)));
        if (found.some((file) => file === undefined)) continue;
        fields[key] = found.map((file) => file!.path);
        files[key] = found.map((file) => file!.hash);
      }
    }

    checkMetrics(declaration, instrument, checks.defaultScore, problem);

    if (problems.length === before) {
      measurements.push({
        name,
        declaration: declaration as MeasurementDeclaration,
        config: fields,
        contentHash: measurementHash({ instrument, version: checks.version, config, files }),
        ...(Object.keys(bundled).length > 0 && { bundledFiles: bundled }),
      });
    }
  }
  return measurements;
}

/** The measurements of `task`, checked. Throws a ConfigError naming every problem. */
export async function loadMeasurements(deps: ProjectDeps, instruments: InstrumentRegistry, root: string, task: string): Promise<Measurement[]> {
  const problems: Problem[] = [];
  const measurements = await checkMeasurements(deps, instruments, root, task, problems);
  if (problems.length > 0) throw problemsError(problems);
  return measurements;
}
