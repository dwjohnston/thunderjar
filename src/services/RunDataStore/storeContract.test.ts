// What every RunDataStore does, run against each: the fake and the relational
// stores, on SQLite, and on Postgres when THUNDERJAR_POSTGRES_URL names one it may create and drop
// schemas and roles in. The relational Postgres store connects as a role that may only select,
// insert and update, as the shared database's writer may.
import { $, SQL } from "bun";
import { Database } from "bun:sqlite";
import { afterEach, describe, expect, test } from "bun:test";
import { TMP_DIR } from "../../testing/cli.ts";
import { FakeRunDataStore } from "./FakeRunDataStore.ts";
import { relationalPostgresStore, relationalSqliteStore } from "./relational/relationalStore.ts";
import { richExecutions, richRuns } from "./relational/samples.ts";
import { containerRunId } from "../../execution/containerRunId.ts";
import { type ContainerRunRecord, type PostrunPurge, type RunDataStore, type RunScores, type Scoring, setupPostgres, storeFileIn } from "./RunDataStore.ts";

const POSTGRES_URL = Bun.env.THUNDERJAR_POSTGRES_URL;

const dirs: string[] = [];
const schemas: string[] = [];
const roles: string[] = [];
afterEach(async () => {
  for (const dir of dirs.splice(0)) await $`rm -rf ${dir}`.quiet();
  if (schemas.length === 0 && roles.length === 0) return;
  const admin = new SQL(POSTGRES_URL!);
  for (const schema of schemas.splice(0)) await admin.unsafe(`DROP SCHEMA IF EXISTS ${schema}, ${schema}_viewer CASCADE`);
  for (const role of roles.splice(0)) await admin.unsafe(`DROP ROLE IF EXISTS ${role}`);
  await admin.close();
});

const sqliteFile = () => {
  const dir = `${TMP_DIR}/data-${crypto.randomUUID()}`;
  dirs.push(dir);
  return storeFileIn(dir);
};

const freshSchema = async () => {
  const schema = `tj_test_${crypto.randomUUID().replaceAll("-", "")}`;
  schemas.push(schema);
  await setupPostgres(POSTGRES_URL!, schema);
  return schema;
};

/** A URL for a new role that may only select, insert and update the tables of `schema`. */
async function writerUrl(schema: string): Promise<string> {
  const role = `${schema}_writer`;
  roles.push(role);
  const admin = new SQL(POSTGRES_URL!);
  await admin.unsafe(`CREATE ROLE ${role} LOGIN PASSWORD 'writer'`);
  await admin.unsafe(`GRANT USAGE ON SCHEMA ${schema} TO ${role}`);
  await admin.unsafe(`GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA ${schema} TO ${role}`);
  await admin.close();
  const url = new URL(POSTGRES_URL!);
  url.username = role;
  url.password = "writer";
  return url.toString();
}

type Kind = "fake" | "sqlite" | "postgres";
const stores: [string, Kind, () => Promise<RunDataStore>][] = [
  ["FakeRunDataStore", "fake", async () => new FakeRunDataStore()],
  ["relationalSqliteStore", "sqlite", async () => relationalSqliteStore(sqliteFile(), { project: "shop" })],
  ...(POSTGRES_URL === undefined
    ? []
    : ([
        [
          "relationalPostgresStore",
          "postgres",
          async () => {
            const schema = await freshSchema();
            return relationalPostgresStore(await writerUrl(schema), "test database", { project: "shop", schema, retryDelaysMs: [] });
          },
        ],
      ] as [string, Kind, () => Promise<RunDataStore>][])),
];

const PURGE: PostrunPurge = { purgedAt: "2026-11-19T09:00:00.000Z", from: "imageStore", reason: "held leaked keys" };
const EXECUTION_ID = richExecutions[0]!.executionId;
const runs = Object.values(richRuns) as ContainerRunRecord[];
const key = (run: ContainerRunRecord) => [run.permutation, run.iteration];

/** Scores of `run`'s pass `pass`, under `metricsHash`, of one metric whose value is `value`. */
const scoresFor = (run: ContainerRunRecord, pass: number, metricsHash: string, value: number, scoredAt = "2026-12-01T00:00:00.000Z"): RunScores => ({
  containerRunId: containerRunId(run),
  pass,
  metricsHash,
  scoredAt,
  values: [
    { measurement: "tests", metric: "passes", metricHash: `${metricsHash}-passes`, outcome: "scored", value },
    { measurement: "tests", metric: "slow", metricHash: `${metricsHash}-slow`, outcome: "notApplicable", message: "no timings" },
  ],
});

/** richRuns.remeasured, its latest pass read with its harness's collectors at version 2. */
const atVersion2: ContainerRunRecord = {
  ...richRuns.remeasured,
  result: Object.fromEntries(Object.entries(richRuns.remeasured.result).map(([name, measure]) => [name, { ...measure, collectorsVersion: 2 }])),
};

/** A scoring of the is-prime task's runs. */
const scoring = (runs: RunScores[]): Scoring => ({
  task: "is-prime",
  description: "Write isPrime.",
  measurements: [{ task: "is-prime", measurement: "tests", measurementHash: "m".repeat(64), instrument: "shell", config: { command: "bun test" } }],
  metrics: [
    { task: "is-prime", measurement: "tests", metric: "passes", metricHash: "x", measurementHash: "m".repeat(64), stat: "rate", better: "higher", scoreSource: "<default score>" },
  ],
  runs,
});

for (const [name, kind, create] of stores) {
  describe(`${name}`, () => {
    test("gives back every shape of execution and container run as it was recorded", async () => {
      const store = await create();
      for (const record of richExecutions) await store.recordExecution(record);
      for (const record of runs) await store.recordContainerRun(record);

      expect(await store.listExecutions()).toEqual([...richExecutions].reverse());
      expect(await store.getExecution(EXECUTION_ID)).toEqual(richExecutions[0]);
      const byKey = [...runs].sort((a, b) => a.permutation - b.permutation || a.iteration - b.iteration);
      expect(await store.containerRunsOf(EXECUTION_ID)).toEqual(byKey);
    });

    test("recording a container run again replaces it: a remeasure adds a pass, a new status replaces the old", async () => {
      const store = await create();
      const unmeasured = { ...richRuns.plain, result: {} };
      await store.recordContainerRun(unmeasured);
      await store.recordContainerRun(richRuns.plain);
      const remeasured = { ...richRuns.plain, result: { tests: richRuns.remeasured.result.tests }, earlierResults: [richRuns.plain.result] };
      await store.recordContainerRun(remeasured);
      await store.recordExecution({ ...richExecutions[0]!, status: "running" });
      await store.recordExecution(richExecutions[0]!);

      expect(await store.containerRunsOf(EXECUTION_ID)).toEqual([remeasured]);
      expect(await store.listExecutions()).toEqual([richExecutions[0]!]);
    });

    test("recording a container run again with fewer turns or models drops the ones it no longer has", async () => {
      const store = await create();
      const several = richRuns.severalTurns;
      await store.recordContainerRun(several);
      await store.recordContainerRun(richRuns.plain);
      const lastTurn = several.turns!.at(-1)!;
      const oneTurn = { ...several, turns: [lastTurn], execution: { ...several.execution, turns: several.execution.turns!.slice(0, 1) } };
      const collected = richRuns.plain.tokenCosts as Extract<NonNullable<ContainerRunRecord["tokenCosts"]>, { outcome: "collected" }>;
      const oneModel = { ...richRuns.plain, tokenCosts: { ...collected, models: collected.models.slice(1) } };
      await store.recordContainerRun(oneTurn);
      await store.recordContainerRun(oneModel);

      expect(await store.containerRunsOf(EXECUTION_ID)).toEqual([oneModel, oneTurn].sort((x, y) => x.permutation - y.permutation || x.iteration - y.iteration));
    });

    test("an execution's container runs are its own, by permutation then iteration", async () => {
      const store = await create();
      const other = "01KCCCCCCCCCCCCCCCCCCCCCCC";
      for (const [p, i] of [[2, 2], [1, 10], [2, 1], [1, 2]] as const) {
        await store.recordContainerRun({ ...richRuns.plain, permutation: p, permutationHash: `${p}`.repeat(64), iteration: i });
      }
      await store.recordContainerRun({ ...richRuns.plain, executionId: other });

      expect((await store.containerRunsOf(EXECUTION_ID)).map(key)).toEqual([
        [1, 2],
        [1, 10],
        [2, 1],
        [2, 2],
      ]);
      expect(await store.containerRunsOf("01KZZZZZZZZZZZZZZZZZZZZZZZ")).toEqual([]);
    });

    test("container runs recorded at once are all kept", async () => {
      const store = await create();

      await Promise.all(Array.from({ length: 8 }, (_, i) => store.recordContainerRun({ ...richRuns.plain, iteration: i + 1 })));

      expect((await store.containerRunsOf(EXECUTION_ID)).map((run) => run.iteration)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    });

    test("marks some, then all, of an execution's postrun images purged, merging purges, and leaves the rest of each record", async () => {
      const store = await create();
      const [a, b] = [richRuns.plain, { ...richRuns.plain, iteration: 2 }];
      await store.recordContainerRun(a);
      await store.recordContainerRun(b);

      expect(await store.markPostrunsPurged(EXECUTION_ID, PURGE, [{ permutation: 1, iteration: 2 }, { permutation: 9, iteration: 9 }])).toEqual([{ ...b, postrunPurge: PURGE }]);
      expect(await store.containerRunsOf(EXECUTION_ID)).toEqual([a, { ...b, postrunPurge: PURGE }]);

      const later = { purgedAt: "2026-11-20T00:00:00.000Z", from: "daemon" } as const;
      await store.markPostrunsPurged(EXECUTION_ID, later);
      expect((await store.containerRunsOf(EXECUTION_ID)).map((run) => run.postrunPurge)).toEqual([later, { ...PURGE, from: "both" }]);
    });

    test("gives back the scores of each run's current pass, under its metrics hash; an unscored run is left out", async () => {
      const store = await create();
      const [a, b] = [richRuns.plain, { ...richRuns.plain, iteration: 2 }];
      await store.recordContainerRun(a);
      await store.recordContainerRun(b);
      await store.recordScores(scoring([scoresFor(a, 1, "h1", 1)]));

      expect(await store.scoresOf(EXECUTION_ID)).toEqual([scoresFor(a, 1, "h1", 1)]);
      expect(await store.scoresOf("01KZZZZZZZZZZZZZZZZZZZZZZZ")).toEqual([]);
    });

    test("a rescore under another metrics hash is what it gives back after; under the same hash, it replaces the values", async () => {
      const store = await create();
      await store.recordContainerRun(richRuns.plain);
      await store.recordScores(scoring([scoresFor(richRuns.plain, 1, "h1", 1)]));
      await store.recordScores(scoring([scoresFor(richRuns.plain, 1, "h2", 0.5, "2026-12-02T00:00:00.000Z")]));

      expect(await store.scoresOf(EXECUTION_ID)).toEqual([scoresFor(richRuns.plain, 1, "h2", 0.5, "2026-12-02T00:00:00.000Z")]);

      await store.recordScores(scoring([scoresFor(richRuns.plain, 1, "h1", 0, "2026-12-03T00:00:00.000Z")]));
      expect(await store.scoresOf(EXECUTION_ID)).toEqual([scoresFor(richRuns.plain, 1, "h1", 0, "2026-12-03T00:00:00.000Z")]);
    });

    test("a run recorded again keeps its scores, unless it has a new pass: then scores of an older pass don't count", async () => {
      const store = await create();
      await store.recordContainerRun(richRuns.plain);
      await store.recordScores(scoring([scoresFor(richRuns.plain, 1, "h1", 1)]));
      await store.recordContainerRun(richRuns.plain);
      await store.markPostrunsPurged(EXECUTION_ID, PURGE);

      expect(await store.scoresOf(EXECUTION_ID)).toEqual([scoresFor(richRuns.plain, 1, "h1", 1)]);

      const remeasured = { ...richRuns.plain, earlierResults: [richRuns.plain.result] };
      await store.recordContainerRun(remeasured);
      expect(await store.scoresOf(EXECUTION_ID)).toEqual([]);

      await store.recordScores(scoring([scoresFor(remeasured, 1, "h3", 1)]));
      expect(await store.scoresOf(EXECUTION_ID)).toEqual([]);

      await store.recordScores(scoring([scoresFor(remeasured, 2, "h1", 0)]));
      expect(await store.scoresOf(EXECUTION_ID)).toEqual([scoresFor(remeasured, 2, "h1", 0)]);
    });

    test("compares a task's runs by their metrics hash: groups newest first, the shown group's metrics, the description and collectors versions", async () => {
      const store = await create();
      const later = "01KCCCCCCCCCCCCCCCCCCCCCCC";
      const [a, b, c] = [richRuns.plain, atVersion2, { ...richRuns.plain, executionId: later }];
      for (const run of [a, b, c, richRuns.severalTurns]) await store.recordContainerRun(run);
      const definitions = (hash: string) =>
        ["passes", "slow"].map((metric) => ({ task: "is-prime", measurement: "tests", metric, metricHash: `${hash}-${metric}`, measurementHash: "m".repeat(64), stat: "rate" as const, scoreSource: "<default score>" }));
      await store.recordScores({ ...scoring([scoresFor(a, 1, "h1", 1), scoresFor(c, 1, "h1", 0)]), metrics: definitions("h1") });
      await store.recordScores({ ...scoring([scoresFor(b, 3, "h2", 1)]), metrics: definitions("h2") });

      expect(await store.comparisonOf("is-prime")).toEqual({
        task: "is-prime",
        description: "Write isPrime.",
        groups: [
          { metricsHash: "h1", latestExecutionId: later, runs: 2 },
          { metricsHash: "h2", latestExecutionId: EXECUTION_ID, runs: 1 },
        ],
        shown: "h1",
        metrics: definitions("h1"),
        collectorsVersions: { alpha: 2 },
      });
      expect((await store.comparisonOf("is-prime", "h2")).metrics).toEqual(definitions("h2"));
      expect((await store.comparisonOf("is-prime", "nope")).shown).toBe("h1");
      expect(await store.comparisonOf("wait")).toEqual({ task: "wait", groups: [], metrics: [], collectorsVersions: { alpha: 2 } });
    });

    test("gives back a task's runs and scores from every execution, newest execution first, the same as each execution's", async () => {
      const store = await create();
      const later = "01KCCCCCCCCCCCCCCCCCCCCCCC";
      const [a, b, c] = [richRuns.plain, { ...richRuns.plain, iteration: 2 }, { ...richRuns.plain, executionId: later }];
      for (const run of [c, b, a]) await store.recordContainerRun(run);
      await store.recordScores(scoring([scoresFor(a, 1, "h1", 1), scoresFor(c, 1, "h1", 0)]));

      expect(await store.containerRunsOfTask("is-prime")).toEqual([...(await store.containerRunsOf(later)), ...(await store.containerRunsOf(EXECUTION_ID))]);
      expect((await store.containerRunsOfTask("is-prime")).map((run) => [run.executionId, run.iteration])).toEqual([
        [later, 1],
        [EXECUTION_ID, 1],
        [EXECUTION_ID, 2],
      ]);
      expect(await store.scoresOfTask("is-prime")).toEqual([scoresFor(c, 1, "h1", 0), scoresFor(a, 1, "h1", 1)]);
      expect(await store.containerRunsOfTask("wait")).toEqual([]);
      expect(await store.scoresOfTask("wait")).toEqual([]);
    });

    test("a harness's collectors version is the highest seen: a run recorded with a lower one doesn't lower it", async () => {
      const store = await create();
      await store.recordContainerRun(atVersion2);
      const lower: ContainerRunRecord = { ...richRuns.plain, result: { tests: { ...richRuns.plain.result.tests!, collectorsVersion: 1 } } };
      await store.recordContainerRun(lower);

      expect((await store.comparisonOf("is-prime")).collectorsVersions).toEqual({ alpha: 2 });
      expect(await store.containerRunsOf(EXECUTION_ID)).toEqual([lower, atVersion2]);
    });

    test("scores of a run not recorded are ignored", async () => {
      const store = await create();
      await store.recordScores(scoring([scoresFor(richRuns.plain, 1, "h1", 1)]));

      expect(await store.scoresOf(EXECUTION_ID)).toEqual([]);
    });

    test("saves an execution's summary, and checks it can be used", async () => {
      const store = await create();
      await store.recordSummary(EXECUTION_ID, { summary: { permutations: [] } as never, totals: { runs: 0, clean: 0, withTokens: 0, withCost: 0 } });

      expect(await store.check()).toBeUndefined();
    });

    if (kind === "sqlite") {
      test("reading a missing file is an empty store, and doesn't create it", async () => {
        const file = sqliteFile();
        const store = relationalSqliteStore(file, { project: "shop" });

        expect(await store.listExecutions()).toEqual([]);
        expect(await store.containerRunsOf(EXECUTION_ID)).toEqual([]);
        expect(await store.executionsPage({ offset: 0, limit: 5 })).toEqual({ items: [], total: 0 });
        expect(await store.markPostrunsPurged(EXECUTION_ID, PURGE)).toEqual([]);
        expect(await store.scoresOf(EXECUTION_ID)).toEqual([]);
        expect(await store.comparisonOf("is-prime")).toEqual({ task: "is-prime", groups: [], metrics: [], collectorsVersions: {} });
        await store.recordScores(scoring([]));
        await store.check();
        expect(await Bun.file(file).exists()).toBe(false);
      });

      test("records the task's description and the definitions runs were scored by", async () => {
        const file = sqliteFile();
        const store = relationalSqliteStore(file, { project: "shop" });
        await store.recordExecution(richExecutions[0]!);
        await store.recordContainerRun(richRuns.plain);
        await store.recordScores(scoring([scoresFor(richRuns.plain, 1, "h1", 1)]));
        await store.recordScores({ ...scoring([]), description: "Write isPrime, fast." });

        const db = new Database(file, { readonly: true });
        expect(db.query("SELECT task, description FROM tasks").all()).toEqual([{ task: "is-prime", description: "Write isPrime, fast." }]);
        expect(db.query("SELECT task, measurement, measurement_hash, instrument, config FROM measurement_definitions").all()).toEqual([
          { task: "is-prime", measurement: "tests", measurement_hash: "m".repeat(64), instrument: "shell", config: '{"command":"bun test"}' },
        ]);
        expect(db.query("SELECT metric, metric_hash, stat, better, score_source FROM metric_definitions").all()).toEqual([
          { metric: "passes", metric_hash: "x", stat: "rate", better: "higher", score_source: "<default score>" },
        ]);
        db.close();
      });

      test("a bare definition is added, but never replaces a full one", async () => {
        const file = sqliteFile();
        const store = relationalSqliteStore(file, { project: "shop" });
        await store.recordExecution(richExecutions[0]!);
        const full = scoring([]).measurements[0]!;
        const { config: _config, ...bare } = full;
        await store.recordScores({ ...scoring([]), measurements: [full] });
        await store.recordScores({ ...scoring([]), measurements: [bare, { ...bare, measurementHash: "old" }] });

        const db = new Database(file, { readonly: true });
        expect(db.query("SELECT measurement_hash, config FROM measurement_definitions ORDER BY measurement_hash").all()).toEqual([
          { measurement_hash: "m".repeat(64), config: '{"command":"bun test"}' },
          { measurement_hash: "old", config: null },
        ]);
        db.close();
      });
    }
  });
}
