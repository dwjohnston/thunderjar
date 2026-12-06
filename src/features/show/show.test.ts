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

// `thunderjar show`, over a store declared here: one execution of a bake-off, two ovens by two
// iterations, with a run of each kind the table has something to say about.
import { describe, expect, test } from "bun:test";
import { containerRunId } from "../../domain/containerRunId.ts";
import type { ExecutionSummary } from "../../domain/executionSummary.ts";
import { FakeDisplayer } from "../../services/Displayer/FakeDisplayer.ts";
import { FakeEnv } from "../../services/Env/FakeEnv.ts";
import { FakeRunDataStore } from "../../services/RunDataStore/FakeRunDataStore.ts";
import { type ContainerRunRecord, type ExecutionRecord, type MetricDefinition, type PostrunPurge, RunDataStoreError, type RunScores } from "../../services/RunDataStore/RunDataStore.ts";
import { show, type ShowOptions } from "./show.ts";

const EXECUTION: ExecutionRecord = {
  executionId: "01KA0000000000000000000001",
  testCase: "bake-off",
  task: "bake-bread",
  startedAt: "2026-10-01T10:12:04.517Z",
  finishedAt: "2026-10-01T10:42:01.717Z",
  status: "complete",
  matrix: { shape: [1, 1, 1, 2, 1], permutations: 2, iterations: 2 },
};

const OVENS = ["gas-oven@1.0.0/small", "wood-oven@1.0.0/large"];

type Outcome = ContainerRunRecord["result"][string]["outcome"];
const measure = (outcome: Outcome) => ({ instrument: "shell", contentHash: "c".repeat(64), measuredAt: "2026-10-01T10:33:00.000Z", outcome });
const measured = (data: unknown): Outcome => ({ outcome: "measured", data }) as Outcome;

/** Container run `<permutation>-<iteration>` of EXECUTION: it exited 0 after 32s, its oven measured hot and its loaf risen. */
const run = (permutation: number, iteration: number, rest: Partial<ContainerRunRecord> = {}): ContainerRunRecord => ({
  executionId: EXECUTION.executionId,
  testCase: EXECUTION.testCase,
  task: EXECUTION.task,
  permutation,
  permutationHash: `${permutation}050f83dc`.padEnd(64, "0"),
  iteration,
  postrunImage: `thunderjar-postrun:${EXECUTION.executionId}-${permutation}-${iteration}`,
  ranAt: "2026-10-01T10:32:00.000Z",
  parameters: {
    baseImage: { name: "node20", parameterHash: "f71eef28".padEnd(64, "0") },
    codeState: { name: "baseline", parameterHash: "e7d31463".padEnd(64, "0") },
    promptSet: { name: "glurk", parameterHash: "cd14120b".padEnd(64, "0") },
    harnessModel: { name: OVENS[permutation - 1]!, parameterHash: "7cf14b84".padEnd(64, "0") },
    initialPrompt: { name: "terse", parameterHash: "4bd07001".padEnd(64, "0") },
  },
  harnessModel: permutation === 1 ? { harness: "gas-oven", version: "1.0.0", modelId: "small-001", model: "small" } : { harness: "wood-oven", version: "1.0.0", modelId: "large-001", model: "large" },
  execution: { startedAt: 0, finishedAt: 32_000, exitCode: 0, timedOut: false, timeoutSeconds: 600 },
  harnessResult: '{"result":"done"}\n',
  result: { loaf: measure(measured({ risen: true, crumbs: 2 })), oven: measure(measured(true)) },
  ...rest,
});

const METRICS: MetricDefinition[] = [
  { task: "bake-bread", measurement: "loaf", metric: "crumbs", metricHash: "crumbs-1", measurementHash: "c", stat: "mean", better: "lower", scoreSource: "(v) => v.crumbs" },
  { task: "bake-bread", measurement: "loaf", metric: "risen", metricHash: "risen-1", measurementHash: "c", stat: "rate", better: "higher", scoreSource: "(v) => v.risen" },
  { task: "bake-bread", measurement: "oven", metric: "hot", metricHash: "hot-1", measurementHash: "c", stat: "rate", scoreSource: "<default score>" },
];

type Value = RunScores["values"][number];
const scored = (measurement: string, metric: string, value: number): Value => ({ measurement, metric, metricHash: `${metric}-1`, outcome: "scored", value });
const unscored = (measurement: string, metric: string, outcome: "notApplicable" | "errored", message?: string): Value => ({ measurement, metric, metricHash: `${metric}-1`, outcome, ...(message === undefined ? {} : { message }) });

/** `of`'s scores under `metricsHash`: by default its loaf risen with 2 crumbs, and its oven hot. */
const scores = (of: ContainerRunRecord, values: Value[] = [scored("loaf", "crumbs", 2), scored("loaf", "risen", 1), scored("oven", "hot", 1)], metricsHash = "c8e3f16a".padEnd(64, "0")): RunScores => ({
  containerRunId: containerRunId(of),
  pass: 1,
  metricsHash,
  scoredAt: "2026-10-01T10:34:00.000Z",
  values,
});

/**
 * The runs of EXECUTION, and their scores:
 *   1-1  all well
 *   1-2  its loaf errored while measuring
 *   2-1  exited 3 with no result file: no loaf to measure, and a cold oven
 *   2-2  its loaf's risen score threw, and its crumbs don't apply
 */
const RUNS = {
  "1-1": run(1, 1),
  "1-2": run(1, 2, { result: { loaf: measure({ outcome: "erroredWhileMeasuring", error: { message: "the oven door was open" } }), oven: measure(measured(true)) } }),
  "2-1": run(2, 1, {
    execution: { startedAt: 0, finishedAt: 5_000, exitCode: 3, timedOut: false, timeoutSeconds: 600 },
    harnessResult: null,
    result: { loaf: measure({ outcome: "skipped", reason: "no file matches **/loaf.txt" }), oven: measure(measured(false)) },
  }),
  "2-2": run(2, 2, { result: { loaf: measure(measured({ exitCode: 1, stdout: "" })), oven: measure(measured(true)) } }),
};

const SCORES = [
  scores(RUNS["1-1"]),
  scores(RUNS["1-2"], [scored("oven", "hot", 1)]),
  scores(RUNS["2-1"], [scored("oven", "hot", 0)]),
  scores(RUNS["2-2"], [unscored("loaf", "crumbs", "notApplicable"), unscored("loaf", "risen", "errored", "score threw: no risen in {exitCode: 1}"), scored("oven", "hot", 1)]),
];

/** What `show` takes, as fakes: a store of `executions` and `runs`, scored with `runScores`. */
async function fakes({ executions = [EXECUTION], runs = Object.values(RUNS), runScores = SCORES }: { executions?: ExecutionRecord[]; runs?: ContainerRunRecord[]; runScores?: RunScores[] } = {}) {
  const runDataStore = new FakeRunDataStore({ executions, containerRuns: runs });
  // A scoring per metrics hash, as `run`, `remeasure` and `rescore` record them.
  for (const metricsHash of new Set(runScores.map((s) => s.metricsHash))) {
    await runDataStore.recordScores({ task: "bake-bread", measurements: [], metrics: METRICS, runs: runScores.filter((s) => s.metricsHash === metricsHash) });
  }
  return { runDataStore, displayer: new FakeDisplayer(), env: FakeEnv({ cwd: "/project" }) };
}

/** What `show` printed, and returned, for `args` over the store `given` describes. */
async function shown(args: [executionId: string, containerRun?: string, options?: ShowOptions], given: Parameters<typeof fakes>[0] = {}) {
  const deps = await fakes(given);
  const exitCode = await show(args[0], args[1], args[2] ?? {}, deps);
  return { exitCode, stdout: deps.displayer.printed.join("\n"), errors: deps.displayer.errors, json: deps.displayer.json, deps };
}

const ID = EXECUTION.executionId;
const PURGE: PostrunPurge = { purgedAt: "2026-11-19T09:00:00.000Z", from: "imageStore", reason: "held leaked keys" };

/** `runs`, with `change` spread over the one named `name`. */
const changed = (name: keyof typeof RUNS, change: Partial<ContainerRunRecord>) => Object.values({ ...RUNS, [name]: { ...RUNS[name], ...change } });

describe("an execution", () => {
  test("a row per permutation by its varying parameters, a column per metric, and why each iteration left out was", async () => {
    expect(await shown([ID])).toMatchObject({
      stdout: `Execution  01KA0000000000000000000001
Test case  bake-off
Task       bake-bread
Started    2026-10-01 10:12
Status     complete
Matrix     2 permutations × 2 iterations
Metrics    c8e3f16a

     harnessModel            runs   loaf.crumbs ↓   loaf.risen ↑   oven.hot
 1   gas-oven@1.0.0/small    2/2    2.0*            1/1*           2/2
 2   wood-oven@1.0.0/large   2/2    –*              –*             1/2

! Agents that didn't end cleanly:
  2-1  exited 3, no result file

* Left out:
  1-2  loaf         errored while measuring  (the oven door was open)
  2-1  loaf         skipped  (no file matches **/loaf.txt)
  2-2  loaf.crumbs  not applicable
  2-2  loaf.risen   score failed  (score threw: no risen in {exitCode: 1})`,
      errors: [],
      exitCode: 0,
    });
  });

  test("as JSON: the summary the table is drawn from, a permutation each, its metrics aggregated", async () => {
    const { json, stdout, exitCode } = await shown([ID, undefined, { json: true }]);
    const [summary] = json as ExecutionSummary[];

    expect({ stdout, exitCode }).toEqual({ stdout: "", exitCode: 0 });
    expect(summary!.measurements).toEqual([
      {
        name: "loaf",
        metrics: [
          { name: "crumbs", stat: "mean", kind: "number", better: "lower" },
          { name: "risen", stat: "rate", kind: "boolean", better: "higher" },
        ],
      },
      { name: "oven", metrics: [{ name: "hot", stat: "rate", kind: "boolean" }] },
    ]);
    expect(summary!.varyingAxes).toEqual(["harnessModel"]);
    expect(summary!.commonParameters).toEqual([
      { axis: "baseImage", name: "node20" },
      { axis: "codeState", name: "baseline" },
      { axis: "promptSet", name: "glurk" },
      { axis: "initialPrompt", name: "terse" },
    ]);
    const [first, second] = summary!.permutations;
    expect(first!.parameters).toMatchObject({ promptSet: "glurk", harnessModel: "gas-oven@1.0.0/small" });
    expect(first!.iterations).toBe(2);
    expect(first!.agent).toEqual([{ end: "done", runs: 2 }]);
    expect(first!.durationMs).toMatchObject({ of: 2 });
    expect(first!.measures.loaf).toEqual({
      measured: 1,
      metrics: {
        crumbs: { kind: "number", stat: "mean", better: "lower", value: 2, applicable: 1, notApplicable: 0, failed: [] },
        risen: { kind: "boolean", stat: "rate", better: "higher", value: 1, applicable: 1, notApplicable: 0, failed: [] },
      },
    });
    expect(first!.leftOut).toEqual([{ run: "1-2", measurement: "loaf", why: "erroredWhileMeasuring", reason: "the oven door was open" }]);
    expect(second!.measures.oven).toEqual({ measured: 2, metrics: { hot: { kind: "boolean", stat: "rate", value: 0.5, applicable: 2, notApplicable: 0, failed: [] } } });
    // 2-2's loaf wasn't what its score reads: its score failed, with why.
    expect<unknown>(second!.measures.loaf!.metrics.risen).toEqual({
      kind: "boolean",
      stat: "rate",
      better: "higher",
      applicable: 0,
      notApplicable: 0,
      failed: [{ iteration: 2, reason: "score threw: no risen in {exitCode: 1}" }],
    });
  });

  test("with no container runs says so, instead of an empty table", async () => {
    const running: ExecutionRecord = { ...EXECUTION, testCase: "example", status: "running", matrix: { shape: [1, 1, 1, 1, 1], permutations: 1, iterations: 1 } };

    expect(await shown([ID], { executions: [running], runs: [], runScores: [] })).toMatchObject({
      stdout: `Execution  01KA0000000000000000000001
Test case  example
Task       bake-bread
Started    2026-10-01 10:12
Status     running
Matrix     1 permutation × 1 iteration

No container runs recorded.`,
      exitCode: 0,
    });
  });

  test("run with overrides says so, below its matrix", async () => {
    const { stdout } = await shown([ID], { executions: [{ ...EXECUTION, overrides: { promptSet: ["glurk"], iterations: 3 } }] });

    expect(stdout).toContain("\nMatrix     2 permutations × 2 iterations\nOverrides  --prompt-set glurk --iterations 3\n");
  });

  test("a permutation without container runs says so, and with none varying, every parameter shows", async () => {
    const { stdout, exitCode } = await shown([ID], { runs: [RUNS["2-2"]], runScores: [SCORES[3]!] });

    expect(stdout).toEndWith(`
     baseImage | codeState | promptSet | harnessModel | initialPrompt   runs   loaf.crumbs ↓   loaf.risen ↑   oven.hot
 1   no container runs
 2   node20 | baseline | glurk | wood-oven@1.0.0/large | terse          1/2    –*              –*             1/1

* Left out:
  2-2  loaf.crumbs  not applicable
  2-2  loaf.risen   score failed  (score threw: no risen in {exitCode: 1})`);
    expect(exitCode).toBe(0);
  });

  test("a run that timed out is listed below the table, measured all the same; with token costs, their means, over the runs that reported them", async () => {
    const timedOut: Partial<ContainerRunRecord> = {
      execution: { startedAt: 0, finishedAt: 600_000, exitCode: null, timedOut: true, timeoutSeconds: 600 },
      harnessResult: null,
      reply: { outcome: "unavailable", reason: "the agent left no result file" },
      tokenCosts: { outcome: "unavailable", reason: "absent" },
    };
    const { stdout, exitCode } = await shown([ID], { runs: [{ ...RUNS["1-1"], ...timedOut }, { ...RUNS["2-2"], ...WITH_TOKENS }], runScores: [SCORES[0]!, scores(RUNS["2-2"])] });

    expect(exitCode).toBe(0);
    expect(stdout).toEndWith(`
     harnessModel            runs   loaf.crumbs ↓   loaf.risen ↑   oven.hot   tokens (mean)   cost (mean)
 1   gas-oven@1.0.0/small    1/2    2.0             1/1            1/1        not reported    —
 2   wood-oven@1.0.0/large   1/2    2.0             1/1            1/1        9,300           $0.045

! Agents that didn't end cleanly:
  1-1  timed out after 600s

* Left out:
  1-1  tokens  not reported  (absent)`);
  });

  test("recorded before token costs were has no columns for them", async () => {
    expect((await shown([ID])).stdout).not.toContain("tokens");
  });

  test("a run that exited non-zero shows why: the last line of its stderr", async () => {
    const { stdout } = await shown([ID], { runs: changed("2-1", { harnessStderr: STDERR }) });

    expect(stdout).toContain("! Agents that didn't end cleanly:\n  2-1  exited 3, no result file  Error: unknown model large\n");
  });

  test("whose postrun images were all purged says so in one line below the table, its measures still aggregated", async () => {
    const { stdout, deps } = await shown([ID, "9-9"]);
    await deps.runDataStore.markPostrunsPurged(ID, PURGE);
    await show(ID, undefined, {}, deps);

    expect(stdout).toBe("");
    expect(deps.displayer.printed[0]).toContain(" 1   gas-oven@1.0.0/small    2/2    2.0*            1/1*           2/2");
    expect(deps.displayer.printed[0]).toEndWith(`
Postrun images purged:
  all 4 runs  2026-11-19 09:00, from the image store  (held leaked keys)`);
  });

  test("with some postrun images purged lists them, a line per purge", async () => {
    const deps = await fakes();
    await deps.runDataStore.markPostrunsPurged(ID, PURGE, [{ permutation: 1, iteration: 2 }, { permutation: 2, iteration: 2 }]);
    await deps.runDataStore.markPostrunsPurged(ID, { purgedAt: "2026-11-18T23:59:00.000Z", from: "daemon" }, [{ permutation: 2, iteration: 1 }]);
    await show(ID, undefined, {}, deps);

    expect(deps.displayer.printed[0]).toEndWith(`
Postrun images purged:
  1-2, 2-2  2026-11-19 09:00, from the image store  (held leaked keys)
  2-1       2026-11-18 23:59, from the local daemon`);
  });

  test("with secrets found in a postrun image says which, in which run, and its JSON carries them", async () => {
    const found = [{ name: "OPENROUTER_API_KEY", files: 1, paths: ["/workspace/.env"] }];
    const given = { runs: changed("2-1", { secretsFound: found }) };
    const table = await shown([ID], given);
    const [summary] = (await shown([ID, undefined, { json: true }], given)).json as ExecutionSummary[];

    expect(table.stdout).toContain(`
! Postrun images that hold a secret's value in their files:
  2-1  OPENROUTER_API_KEY  1 file: /workspace/.env
  If one was pushed, treat its secrets as exposed, and rotate them.
`);
    expect(summary!.permutations[1]!.secretsFound).toEqual([{ run: "2-1", ...found[0]! }]);
    expect(summary!.permutations[0]).not.toHaveProperty("secretsFound");
  });

  test("a run scored under another metrics hash is outdated: left out of every metric, its costs still shown; a purged one says it can't be remeasured", async () => {
    const older = scores(RUNS["2-2"], undefined, "older");
    const given = { runs: [RUNS["1-1"], { ...RUNS["2-2"], ...WITH_TOKENS, postrunPurge: PURGE }], runScores: [SCORES[0]!, older] };
    const { stdout, exitCode } = await shown([ID], given);

    expect(stdout).toContain(" 2   wood-oven@1.0.0/large   1/2    –*              –*             –*         9,300           $0.045\n");
    expect(stdout).toContain(`
Outdated, so left out of every metric: scored under another metrics hash, or never scored:
  2-2  purged: can't be remeasured
`);
    expect(stdout).toContain("Metrics    c8e3f16a  (1 other group of this task's runs: pick one with --metrics-hash)\n");
    expect((await shown([ID, "2-2"], given)).stdout).toContain("  oven.hot       outdated  (scored under another metrics hash; purged, so it can't be remeasured)");
    expect(exitCode).toBe(0);
  });

  test("with a metrics hash shows another group of the task's runs, by a prefix of its hash; one the task hasn't is an error", async () => {
    const given = { runs: [RUNS["1-1"], RUNS["2-2"]], runScores: [SCORES[0]!, scores(RUNS["2-2"], undefined, "older")] };
    const older = await shown([ID, undefined, { metricsHash: "old" }], given);
    const missing = await shown([ID, undefined, { metricsHash: "nope" }], given);

    expect(older.stdout).toContain("Metrics    older  (1 other group of this task's runs: pick one with --metrics-hash)\n");
    expect(older.stdout).toContain("Outdated, so left out of every metric: scored under another metrics hash, or never scored:\n  1-1  remeasure or rescore it to compare");
    expect(missing).toMatchObject({ stdout: "", errors: ["Task bake-bread has no runs scored under metrics hash nope."], exitCode: 1 });
  });

  test("a run measured with older collectors than its harness's latest gets an asterisk, in the table and on its own", async () => {
    // Another execution's run of the wood oven was measured with collectors v2.
    const newer = { ...RUNS["2-1"], executionId: "01KA0000000000000000000002", result: { oven: { ...measure(measured(true)), collectorsVersion: 2 } } };
    const given = { runs: [...Object.values(RUNS), newer] };
    const table = await shown([ID], given);
    const one = await shown([ID, "2-2"], given);

    expect(table.stdout).toContain(" 2   wood-oven@1.0.0/large   2/2*   ");
    expect(table.stdout).toContain("\n* Measured with older collectors than their harness's latest:\n  2-1  collectors version unknown, latest v2\n  2-2  collectors version unknown, latest v2");
    expect(one.stdout).toContain("  loaf*  ");
    expect(one.stdout).toContain("  * collectors version unknown, latest v2: remeasure it to read the latest\n");
  });

  test("an unknown execution is an error", async () => {
    expect(await shown(["nope"])).toMatchObject({ stdout: "", errors: ["No execution nope recorded. List them with `thunderjar executions`."], exitCode: 1 });
  });

  test("a store that can't be read is an error naming it, relative to the working directory", async () => {
    const deps = await fakes();
    deps.runDataStore.failure = new RunDataStoreError("/project/.thunderjar/.data/runs.sqlite", "its row of 1-1 isn't JSON");

    expect(await show(ID, undefined, {}, deps)).toBe(1);
    expect(deps.displayer.errors).toEqual(["Can't read .thunderjar/.data/runs.sqlite: its row of 1-1 isn't JSON"]);
    expect(deps.displayer.printed).toEqual([]);
  });
});

/** 24 retries, then why it gave up. */
const STDERR = [...Array.from({ length: 24 }, (_, i) => `retrying ${i + 1}`), "Error: unknown model large", ""].join("\n");

const WITH_TOKENS: Partial<ContainerRunRecord> = {
  reply: { outcome: "collected", text: "I baked the loaf, and tasted it." },
  tokenCosts: { outcome: "collected", models: [{ model: "large-001", inputTokens: 9000, outputTokens: 300, cacheCreationTokens: 0, cacheReadTokens: 0, costUsd: 0.045, costBasis: "list" }] },
};

describe("a container run", () => {
  test("its parameters, how the agent ran, each measure as stored, and each metric's score, or why it has none", async () => {
    expect(await shown([ID, "2-2"])).toMatchObject({
      stdout: `Container run  2-2
Execution      01KA0000000000000000000001  (bake-off)
Permutation    2  (2050f83d), iteration 2
Postrun image  thunderjar-postrun:01KA0000000000000000000001-2-2
Ran at         2026-10-01 10:32

Parameters
  baseImage      node20                 f71eef28
  codeState      baseline               e7d31463
  promptSet      glurk                  cd14120b
  harnessModel   wood-oven@1.0.0/large  7cf14b84
  initialPrompt  terse                  4bd07001

Harness      wood-oven 1.0.0
Model        large  (large-001)
Duration     0:32
Exit         0
Result file  18 bytes

Measures
  loaf  {exitCode: 1, stdout: ""}
  oven  true

Metrics
  loaf.crumbs ↓  not applicable
  loaf.risen ↑   score failed  (score threw: no risen in {exitCode: 1})
  oven.hot       true`,
      errors: [],
      exitCode: 0,
    });
  });

  test("as JSON: its record", async () => {
    const { json, stdout, exitCode } = await shown([ID, "2-1", { json: true }]);

    expect({ stdout, exitCode }).toEqual({ stdout: "", exitCode: 0 });
    expect(json).toEqual([RUNS["2-1"]]);
  });

  test("can be named by its postrun image", async () => {
    expect((await shown([ID, `thunderjar-postrun:${ID}-1-1`])).stdout).toStartWith("Container run  1-1\n");
  });

  test("an unknown one is an error", async () => {
    expect(await shown([ID, "9-9"])).toMatchObject({ stdout: "", errors: ["Execution 01KA0000000000000000000001 has no container run 9-9."], exitCode: 1 });
  });

  test("errored while measuring, skipped, and exited non-zero: each says so; a measure that isn't measured has no metric", async () => {
    const errored = await shown([ID, "1-2"]);
    const failed = await shown([ID, "2-1"]);

    expect(errored.stdout).toContain("  loaf  errored while measuring  (the oven door was open)\n");
    expect(errored.stdout).toContain("  loaf.crumbs ↓  no measure\n  loaf.risen ↑   no measure\n  oven.hot       true");
    expect(failed.stdout).toContain("Exit         3\nResult file  none\n");
    expect(failed.stdout).toContain("  loaf  skipped  (no file matches **/loaf.txt)\n  oven  false\n");
  });

  test("that timed out says so, with how long it ran before it was killed, and why it has no reply or token costs", async () => {
    const timedOut: Partial<ContainerRunRecord> = {
      execution: { startedAt: 0, finishedAt: 600_000, exitCode: null, timedOut: true, timeoutSeconds: 600 },
      harnessResult: null,
      reply: { outcome: "unavailable", reason: "the agent left no result file" },
      tokenCosts: { outcome: "unavailable", reason: "absent" },
    };
    const { stdout, exitCode } = await shown([ID, "1-1"], { runs: changed("1-1", timedOut) });

    expect(exitCode).toBe(0);
    expect(stdout).toContain("Duration     10:00\nExit         timed out after 600s\nResult file  none\n\nReply\n  none  (the agent left no result file)\n\nToken costs\n  none  (absent)\n\nMeasures\n");
  });

  test("recorded with a reply and token costs shows them, under the agent's run", async () => {
    const { stdout } = await shown([ID, "2-2"], { runs: changed("2-2", WITH_TOKENS) });

    expect(stdout).toContain(`
Exit         0
Result file  18 bytes

Reply
  I baked the loaf, and tasted it.

Token costs
  model      input  output  cache write  cache read  cost
  large-001  9,000  300     0            0           $0.045

Measures
`);
  });

  test("that exited non-zero shows its stderr's tail", async () => {
    const { stdout } = await shown([ID, "2-1"], { runs: changed("2-1", { harnessStderr: STDERR }) });

    expect(stdout).toContain(`
Exit         3
Result file  none
Stderr       ${new TextEncoder().encode(STDERR).length} bytes

Stderr
  … 5 lines before
${Array.from({ length: 19 }, (_, i) => `  retrying ${i + 6}`).join("\n")}
  Error: unknown model large

`);
  });

  test("whose postrun image was purged says when, where from and why, beside it; its JSON, and the execution's, have it", async () => {
    const deps = await fakes();
    await deps.runDataStore.markPostrunsPurged(ID, { ...PURGE, from: "both" }, [{ permutation: 2, iteration: 2 }]);
    await show(ID, "2-2", {}, deps);
    await show(ID, "2-2", { json: true }, deps);
    await show(ID, undefined, { json: true }, deps);
    const [record, summary] = deps.displayer.json as [ContainerRunRecord, ExecutionSummary];

    expect(deps.displayer.printed[0]).toContain(`
Postrun image  thunderjar-postrun:01KA0000000000000000000001-2-2
Purged         2026-11-19 09:00, from the local daemon and the image store  (held leaked keys)
Ran at         2026-10-01 10:32
`);
    expect(record.postrunPurge).toEqual({ ...PURGE, from: "both" });
    expect(summary.permutations.map(({ purged }) => purged)).toEqual([[], [{ run: "2-2", ...PURGE, from: "both" }]]);
  });

  test("never purged has no purge", async () => {
    const [record] = (await shown([ID, "2-2", { json: true }])).json as ContainerRunRecord[];

    expect(record!.postrunPurge).toBeUndefined();
  });

  test("recorded with its test case's env and secretEnv shows them, values for env, names only for secretEnv; one recorded without shows neither", async () => {
    const given = { runs: changed("2-1", { env: { NODE_ENV: "test", GREETING: "hello, world" }, secretEnv: ["DATABASE_URL"] }) };
    const withEnv = await shown([ID, "2-1"], given);
    const without = await shown([ID, "1-1"], given);

    expect(withEnv.stdout).toContain(`  initialPrompt  terse                  4bd07001

Environment
  NODE_ENV      test
  GREETING      hello, world
  DATABASE_URL  secret, from the shell: not recorded

Harness      wood-oven 1.0.0
`);
    expect(without.stdout).not.toContain("Environment");
    expect((await shown([ID, "2-1", { json: true }], given)).json[0]).toMatchObject({ env: { NODE_ENV: "test", GREETING: "hello, world" }, secretEnv: ["DATABASE_URL"] });
  });

  test("recorded with the variables its harness gave its agent shows their names only", async () => {
    const { stdout } = await shown([ID, "2-1"], { runs: changed("2-1", { harnessEnv: ["CLAUDE_CODE_OAUTH_TOKEN"] }) });

    expect(stdout).toContain(`
Environment
  CLAUDE_CODE_OAUTH_TOKEN  the harness's, from the shell: not recorded

Harness      wood-oven 1.0.0
`);
  });

  test("recorded with secrets found in its postrun image says which, where, and that they're exposed if it was pushed; one without says nothing", async () => {
    const found = [
      { name: "OPENROUTER_API_KEY", files: 4, paths: ["/root/.bash_history", "/workspace/.env", "/workspace/agent.log", "/workspace/notes.md"] },
      { name: "DATABASE_URL", files: 1, paths: ["/workspace/.env"] },
    ];
    const given = { runs: changed("2-1", { secretsFound: found }) };

    expect((await shown([ID, "2-1"], given)).stdout).toContain(`  initialPrompt  terse                  4bd07001

Secrets in its postrun image
  OPENROUTER_API_KEY  4 files: /root/.bash_history, /workspace/.env, /workspace/agent.log, …
  DATABASE_URL        1 file: /workspace/.env
  Its postrun image holds these secrets' values in its files. If it was pushed, treat them as exposed, and rotate them.

Harness      wood-oven 1.0.0
`);
    expect((await shown([ID, "1-1"], given)).stdout).not.toContain("Secrets");
  });

  test("whose postrun image couldn't be searched for secrets says so, and why", async () => {
    const { stdout } = await shown([ID, "2-1"], { runs: changed("2-1", { secretSearchFailed: "it took longer than 120s" }) });

    expect(stdout).toContain(`
Secrets in its postrun image
  not searched  (it took longer than 120s): it may hold one

Harness      wood-oven 1.0.0
`);
  });
});
