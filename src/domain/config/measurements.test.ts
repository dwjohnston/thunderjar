import { describe, expect, test } from "bun:test";
import { declareMeasurement } from "../../export/declarations.ts";
import { instruments } from "../../instruments/instruments.ts";
import { type FakeProjectDescription, fakeProject } from "../../testing/fakeProject.ts";
import { type InstrumentRegistry, loadMeasurements } from "./measurements.ts";
import { ConfigError } from "./problems.ts";

const ROOT = "/project/.thunderjar";
const MEASUREMENTS = "parameters/tasks/is-prime/measurements";
const DIR = `${ROOT}/${MEASUREMENTS}`;

const isPrimeTsExists = declareMeasurement({ instrument: "fileCreated", config: { glob: "**/isPrime.ts" }, metrics: { exists: { stat: "rate" } } });
const isPrimeTests = declareMeasurement({
  instrument: "bunTestFile",
  config: { subject: "**/isPrime.ts", test: "./isPrime.test.ts" },
  metrics: { passRate: { stat: "mean", better: "higher" } },
});
const tsIgnoreCount = declareMeasurement({ instrument: "grep", config: { glob: "**/*.ts", pattern: "@ts-ignore" }, metrics: { count: { stat: "mean" } } });
const saysArr = declareMeasurement({ instrument: "replyMatches", config: { pattern: "\\bArr\\b" }, metrics: { matches: { stat: "rate" } } });

const TEST_FILE = 'import { expect, test } from "bun:test";\n\ntest("17 is prime", () => expect(isPrime(17)).toBe(true));\n';

/** A project whose task `is-prime` has `measurements`, and the files that come with them. */
const project = (measurements: Record<string, unknown> = { isPrimeTsExists, isPrimeTests, tsIgnoreCount, saysArr }, files: Record<string, string> = {}) =>
  fakeProject({
    tasks: { "is-prime": { measurements } },
    files: { [`${MEASUREMENTS}/isPrime.test.ts`]: TEST_FILE, [`${MEASUREMENTS}/isPrime.reference.ts`]: "export const isPrime = (n: number) => n >= 2;\n", ...files },
    // Files that come with a measurement, not measurements: never imported.
    modules: { [`${MEASUREMENTS}/isPrime.test.ts`]: new Error("a test file is not loaded"), [`${MEASUREMENTS}/isPrime.reference.ts`]: new Error("a reference is not loaded") },
  } satisfies FakeProjectDescription);

const load = (from = project(), registry: InstrumentRegistry = instruments) => loadMeasurements(from, registry, from.root, "is-prime");

/** Each measurement's content hash, by name. */
const hashes = async (from = project()) => Object.fromEntries((await load(from)).map(({ name, contentHash }) => [name, contentHash]));

describe(loadMeasurements, () => {
  test("loads each measurement of the task, named by its file, sorted, leaving out the files that come with them", async () => {
    const measurements = await load();

    expect(measurements.map(({ name }) => name)).toEqual(["isPrimeTests", "isPrimeTsExists", "saysArr", "tsIgnoreCount"]);
    expect(measurements[1]).toEqual({
      name: "isPrimeTsExists",
      declaration: { instrument: "fileCreated", config: { glob: "**/isPrime.ts" }, metrics: { exists: { stat: "rate" } } },
      config: { glob: "**/isPrime.ts" },
      contentHash: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
  });

  test("gives a test as an absolute path, and keeps its text", async () => {
    const found = (await load()).find(({ name }) => name === "isPrimeTests");

    expect(found?.config).toEqual({ subject: "**/isPrime.ts", test: `${DIR}/isPrime.test.ts` });
    expect(found?.bundledFiles).toEqual({ [`${DIR}/isPrime.test.ts`]: TEST_FILE });
  });

  test("gives each of a list of bundled files as an absolute path, and hashes what they hold", async () => {
    const withCases = declareMeasurement({
      instrument: "bunTestFile",
      config: { subject: "**/isPrime.ts", test: "./isPrime.test.ts", files: ["./cases.helpers.ts"] },
      metrics: { passRate: { stat: "mean" } },
    });
    const withHelper = (helper: string) => project({ withCases }, { [`${MEASUREMENTS}/cases.helpers.ts`]: helper });

    const [before] = await load(withHelper("export const cases = [2, 3];\n"));
    const [after] = await load(withHelper("export const cases = [2, 5];\n"));

    expect(before?.config).toEqual({ subject: "**/isPrime.ts", test: `${DIR}/isPrime.test.ts`, files: [`${DIR}/cases.helpers.ts`] });
    expect(after?.contentHash).not.toBe(before?.contentHash as string);
  });

  test("fails for a bundled file in a list that doesn't exist", async () => {
    const withCases = declareMeasurement({
      instrument: "bunTestFile",
      config: { subject: "**/isPrime.ts", test: "./isPrime.test.ts", files: ["./missing.ts"] },
      metrics: { passRate: { stat: "mean" } },
    });

    await expect(load(project({ withCases }))).rejects.toThrow(
      new ConfigError(`.thunderjar/${MEASUREMENTS}/withCases.ts: config.files: "./missing.ts" has no matching .thunderjar/${MEASUREMENTS}/missing.ts`),
    );
  });

  test("a task without a measurements folder has none", async () => {
    const empty = fakeProject({ tasks: { "is-prime": {} } });

    expect(await loadMeasurements(empty, instruments, empty.root, "is-prime")).toEqual([]);
  });

  test("a measurement's content hash is of its instrument, config and test, not its name, how its values combine, or the test's reference implementation", async () => {
    const before = await hashes();

    expect(await hashes()).toEqual(before);
    const combined = declareMeasurement({ instrument: "grep", config: { glob: "**/*.ts", pattern: "@ts-ignore" }, metrics: { total: { stat: "sum" }, most: { stat: "max" } } });
    expect((await hashes(project({ tsIgnoreCount: combined }))).tsIgnoreCount).toBe(before.tsIgnoreCount as string);
    expect((await hashes(project({ ignores: tsIgnoreCount }))).ignores).toBe(before.tsIgnoreCount as string);

    const configChanged = declareMeasurement({ instrument: "grep", config: { glob: "**/*.ts", pattern: "@ts-expect-error" }, metrics: { count: { stat: "mean" } } });
    const withConfig = await hashes(project({ isPrimeTsExists, tsIgnoreCount: configChanged }));
    expect(withConfig.tsIgnoreCount).not.toBe(before.tsIgnoreCount as string);
    expect(withConfig.isPrimeTsExists).toBe(before.isPrimeTsExists as string);

    const testChanged = await hashes(project(undefined, { [`${MEASUREMENTS}/isPrime.test.ts`]: TEST_FILE.replaceAll("17", "19") }));
    expect(testChanged.isPrimeTests).not.toBe(before.isPrimeTests as string);
    expect(testChanged.tsIgnoreCount).toBe(before.tsIgnoreCount as string);
    // The reference implementation is only for running the test on the host: the test doesn't
    // import it when measured.
    expect(await hashes(project(undefined, { [`${MEASUREMENTS}/isPrime.reference.ts`]: "export const isPrime = (n: number) => n > 1;\n" }))).toEqual(before);
  });

  test("fails, naming every problem, for measurements that don't fit their instrument", async () => {
    const broken = declareMeasurement({ instrument: "grep", config: { glob: "*.ts" }, metrics: { count: { stat: "rate" } } } as never);

    await expect(load(project({ broken }))).rejects.toThrow(
      new ConfigError(
        `.thunderjar/${MEASUREMENTS}/broken.ts: config.pattern: must be a JavaScript regular expression, got undefined`,
        `.thunderjar/${MEASUREMENTS}/broken.ts: metrics.count.stat: "rate" doesn't combine grep's default score, a number. Use one of: mean, median, min, max, sum, or give the metric a score`,
      ),
    );
  });

  test("fails for an instrument that isn't one, listing those that are", async () => {
    const broken = declareMeasurement({ instrument: "stopwatch", config: {}, metrics: { seconds: { stat: "mean" } } } as never);
    const registry: InstrumentRegistry = { ruler: { version: 1, checkConfig: () => [] }, scales: { version: 1, checkConfig: () => [] } };

    await expect(load(project({ broken }), registry)).rejects.toThrow(
      new ConfigError(`.thunderjar/${MEASUREMENTS}/broken.ts: instrument: "stopwatch" is not a known instrument. Known instruments: ruler, scales`),
    );
  });

  test("fails, naming every problem, for metrics that are wrong", async () => {
    const problems = async (rest: Record<string, unknown>) => {
      const broken = declareMeasurement({ instrument: "fileCreated", config: { glob: "*.ts" }, ...rest } as never);
      try {
        await load(project({ broken }));
        return [];
      } catch (error) {
        return (error as ConfigError).message.split("\n").map((line) => line.replace(`.thunderjar/${MEASUREMENTS}/broken.ts: `, ""));
      }
    };

    expect(await problems({})).toEqual(["metrics: must be an object of metrics by name, got undefined"]);
    expect(await problems({ metrics: {} })).toEqual(["metrics: must have at least one metric"]);
    expect(await problems({ aggregate: ["rate"] })).toEqual(['aggregate: is no longer supported: use metrics, e.g. metrics: { passes: { stat: "rate" } }']);
    expect(await problems({ metrics: { "is-there": { stat: "rate" } } })).toEqual(['metrics.is-there: "is-there" is not a metric name: use an identifier, e.g. passRate']);
    expect(await problems({ metrics: { exists: { stat: "average" } } })).toEqual([
      'metrics.exists.stat: "average" is not a statistic. Use one of: rate, count, mean, median, min, max, sum',
    ]);
    expect(await problems({ metrics: { exists: { stat: "rate", better: "more" } } })).toEqual(['metrics.exists.better: must be "higher" or "lower", got "more"']);
    expect(await problems({ metrics: { exists: { stat: "rate", score: true } } })).toEqual(["metrics.exists.score: must be a function of fileCreated's value, got true"]);
    // A score of its own decides what it scores, so its stat isn't checked until it's read.
    expect(await problems({ metrics: { files: { stat: "mean", score: (v: boolean) => (v ? 1 : 0) } } })).toEqual([]);
  });

  test("includes the instrument's version in the content hash", async () => {
    const hashOf = async (registry: InstrumentRegistry) => (await load(project(), registry)).find(({ name }) => name === "isPrimeTests")?.contentHash;
    const { bunTestFile } = instruments;

    expect(await hashOf({ ...instruments, bunTestFile: { ...bunTestFile, version: bunTestFile.version + 1 } })).not.toBe((await hashOf(instruments)) as string);
  });
});
