// `thunderjar show`, through the CLI. It only reads the store, so it runs on the scenarios
// unchanged: 0203 has a run data store checked in, of four executions. Stores changed for a test
// are copied to a temporary `--data-dir`, never changed in the scenario. Any of these can be run
// by hand, e.g. `bun run fixture 0203 show 01m3vf68s54p5eyn5s3t1ygkdj`.
import { afterEach, describe, expect, test } from "bun:test";
import { $ } from "bun";
import { Database } from "bun:sqlite";
import { copyScenarioProject, TMP_DIR, thunderjar } from "../../../testing/cli.ts";
import { scenario } from "../../../testing/scenario.ts";
import { type ContainerRunRecord, type PostrunPurge, sqliteStore, storeFileIn } from "../../../store/runDataStore.ts";

const PURGE: PostrunPurge = { purgedAt: "2026-11-19T09:00:00.000Z", from: "imageStore", reason: "held leaked keys" };

/** Is-prime-baseline: complete, 8 permutations × 5 iterations; 2-4 errored and 6-3 skipped measures. */
const BASELINE = "01m3vf68s54p5eyn5s3t1ygkdj";
/** Two-harnesses: failed, 2 permutations × 1 iteration; fake-harness-beta's run exited 3. */
const TWO_HARNESSES = "01m3ygz4g89aqh8yey8em0twpq";
/** Example: running, with no container runs yet. */
const RUNNING = "01m40g5972dza3k7g3d36k55zw";
/** Two-harnesses: failed, fake-harness-alpha's run timed out after 600s. */
const TIMED_OUT = "01m430hgt00w0g80g80m3g2102";

const dirs: string[] = [];

/** A copy of 0203's store, as a `--data-dir` removed after the test. */
async function copyOfStore(): Promise<string> {
  const dir = `${TMP_DIR}/data-${crypto.randomUUID()}`;
  dirs.push(dir);
  await $`mkdir -p ${dir} && cp -R ${scenario("0203")}/.thunderjar/.data/. ${dir}`.quiet();
  return dir;
}

/** Runs `sql` on the store in `dataDir`, a copy of a scenario's. */
function changeStore(dataDir: string, sql: string, params: Record<string, string> = {}) {
  const db = new Database(`${dataDir}/runs.sqlite`, { strict: true });
  db.query(sql).run(params);
  db.close();
}

/** Records again, changed by `change`, the container runs of permutation `permutation` of execution `id` in the store in `dataDir`. */
async function changeRuns(dataDir: string, id: string, permutation: number, change: (run: ContainerRunRecord) => ContainerRunRecord) {
  const store = sqliteStore(storeFileIn(dataDir), { project: "fixture-0203" });
  for (const run of await store.containerRunsOf(id)) if (run.permutation === permutation) await store.recordContainerRun(change(run));
}

afterEach(async () => {
  for (const dir of dirs.splice(0)) await $`rm -rf ${dir}`.quiet();
});

describe("0203 recorded executions", () => {
  test("<execution>: a row per permutation by its varying parameters, a column per metric, and why each iteration left out was", async () => {
    expect(await thunderjar(scenario("0203"), ["show", BASELINE])).toEqual({
      stdout: `Execution  <ULID>
Test case  is-prime-baseline
Task       is-prime
Started    2026-10-01 10:12
Status     complete
Matrix     8 permutations × 5 iterations
Metrics    c8e3f16a

     promptSet | harnessModel | initialPrompt                    runs   isPrimeShape.comments   isPrimeShape.lines ↓   isPrimeShape.singleExport ↑   isPrimeTests.passRate ↑   isPrimeTests.passed ↑   isPrimeTsExists.exists   tsIgnoreCount.count
 1   snerk | fake-harness-alpha@1.0.0/fake-model-small | plain   5/5    2.0*                    3.0*                   4/4*                          0.6                       3.2                     5/5                      1.0
 2   snerk | fake-harness-alpha@1.0.0/fake-model-small | terse   5/5    2.0                     3.0                    5/5                           0.6*                      3.0*                    5/5                      1.2
 3   snerk | fake-harness-beta@1.0.0/fake-model-large | plain    5/5    1.0                     2.0                    5/5                           1.0                       5.0                     5/5                      0.0
 4   snerk | fake-harness-beta@1.0.0/fake-model-large | terse    5/5    1.0                     2.0                    5/5                           1.0                       4.8                     5/5                      0.0
 5   glurk | fake-harness-alpha@1.0.0/fake-model-small | plain   5/5    2.0                     3.0                    5/5                           0.6                       3.0                     5/5                      0.8
 6   glurk | fake-harness-alpha@1.0.0/fake-model-small | terse   5/5    2.0*                    3.0*                   4/4*                          0.6*                      3.0*                    4/5                      1.0*
 7   glurk | fake-harness-beta@1.0.0/fake-model-large | plain    5/5    1.0                     2.0                    5/5                           1.0                       5.0                     5/5                      0.2
 8   glurk | fake-harness-beta@1.0.0/fake-model-large | terse    5/5    1.0                     2.0                    5/5                           1.0                       5.0                     5/5                      0.0

* Left out:
  1-3  isPrimeShape.comments      score failed  (score threw: JSON Parse error: Unexpected identifier "warning")
  1-3  isPrimeShape.lines         score failed  (score threw: JSON Parse error: Unexpected identifier "warning")
  1-3  isPrimeShape.singleExport  score failed  (score threw: JSON Parse error: Unexpected identifier "warning")
  2-4  isPrimeTests               errored while measuring  (isPrime.test.ts didn't run against isPrime.ts: error: Unexpected end of file)
  6-3  isPrimeShape.comments      not applicable
  6-3  isPrimeShape.lines         not applicable
  6-3  isPrimeShape.singleExport  not applicable
  6-3  isPrimeTests               skipped  (no file matches **/isPrime.ts)
  6-3  tsIgnoreCount              skipped  (no file matches **/*.ts)
`,
      stderr: "",
      exitCode: 0,
    });
  });

  test("<execution> --json: the summary the table is drawn from, a permutation each, its metrics aggregated", async () => {
    const { stdout, stderr, exitCode } = await thunderjar(scenario("0203"), ["show", BASELINE, "--json"]);
    expect({ stderr, exitCode }).toEqual({ stderr: "", exitCode: 0 });
    const summary = JSON.parse(stdout);

    expect(summary.measurements).toEqual([
      {
        name: "isPrimeShape",
        metrics: [
          { name: "comments", stat: "mean", kind: "number" },
          { name: "lines", stat: "median", kind: "number", better: "lower" },
          { name: "singleExport", stat: "rate", kind: "boolean", better: "higher" },
        ],
      },
      {
        name: "isPrimeTests",
        metrics: [
          { name: "passRate", stat: "mean", kind: "number", better: "higher" },
          { name: "passed", stat: "mean", kind: "number", better: "higher" },
        ],
      },
      { name: "isPrimeTsExists", metrics: [{ name: "exists", stat: "rate", kind: "boolean" }] },
      { name: "tsIgnoreCount", metrics: [{ name: "count", stat: "mean", kind: "number" }] },
    ]);
    expect(summary.varyingAxes).toEqual(["promptSet", "harnessModel", "initialPrompt"]);
    expect(summary.commonParameters).toEqual([
      { axis: "baseImage", name: "node20" },
      { axis: "codeState", name: "baseline" },
    ]);
    expect(summary.permutations).toHaveLength(8);
    const [, second] = summary.permutations;
    expect(second.parameters).toMatchObject({ promptSet: "snerk", initialPrompt: "terse" });
    expect(second.iterations).toBe(5);
    expect(second.agent).toEqual([{ end: "done", runs: 5 }]);
    expect(second.measures.isPrimeTests).toEqual({
      measured: 4,
      metrics: {
        passRate: { kind: "number", stat: "mean", better: "higher", value: 0.6, applicable: 4, notApplicable: 0, failed: [] },
        passed: { kind: "number", stat: "mean", better: "higher", value: 3, applicable: 4, notApplicable: 0, failed: [] },
      },
    });
    expect(second.measures.isPrimeTsExists).toEqual({
      measured: 5,
      metrics: { exists: { kind: "boolean", stat: "rate", value: 1, applicable: 5, notApplicable: 0, failed: [] } },
    });
    expect(second.leftOut).toEqual([
      {
        run: "2-4",
        measurement: "isPrimeTests",
        why: "erroredWhileMeasuring",
        reason: "isPrime.test.ts didn't run against isPrime.ts: error: Unexpected end of file",
      },
    ]);
    // 1-3's isPrimeShape printed a warning before its JSON: each of its metrics' scores failed, with why.
    const [first] = summary.permutations;
    expect(first.measures.isPrimeShape.metrics.lines).toEqual({
      kind: "number",
      stat: "median",
      better: "lower",
      value: 3,
      applicable: 4,
      notApplicable: 0,
      failed: [{ iteration: 3, reason: 'score threw: JSON Parse error: Unexpected identifier "warning"' }],
    });
    expect(second.durationMs).toMatchObject({ of: 5 });
  });

  test("<execution> <container run> --json: its record", async () => {
    const { stdout, exitCode } = await thunderjar(scenario("0203"), ["show", BASELINE, "6-3", "--json"]);
    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toMatchObject({ permutation: 6, iteration: 3, parameters: { promptSet: { name: "glurk" } } });
  });

  test("<execution> that failed: a metric no iteration has a score for shows –, and a rate counts only the iterations it applies to", async () => {
    expect(await thunderjar(scenario("0203"), ["show", TWO_HARNESSES])).toEqual({
      stdout: `Execution  <ULID>
Test case  two-harnesses
Task       is-prime
Started    2026-10-02 14:40
Status     failed
Matrix     2 permutations × 1 iteration
Metrics    c8e3f16a

     harnessModel                                runs   isPrimeShape.comments   isPrimeShape.lines ↓   isPrimeShape.singleExport ↑   isPrimeTests.passRate ↑   isPrimeTests.passed ↑   isPrimeTsExists.exists   tsIgnoreCount.count
 1   fake-harness-alpha@1.0.0/fake-model-small   1/1    2.0                     3.0                    1/1                           0.6                       3.0                     1/1                      1.0
 2   fake-harness-beta@1.0.0/fake-model-large    1/1    –*                      –*                     –*                            –*                        –*                      0/1                      –*

! Agents that didn't end cleanly:
  2-1  exited 3, no result file

* Left out:
  2-1  isPrimeShape.comments      not applicable
  2-1  isPrimeShape.lines         not applicable
  2-1  isPrimeShape.singleExport  not applicable
  2-1  isPrimeTests               skipped  (no file matches **/isPrime.ts)
  2-1  tsIgnoreCount              skipped  (no file matches **/*.ts)
`,
      stderr: "",
      exitCode: 0,
    });
  });

  test("<execution> with no container runs says so, instead of an empty table", async () => {
    expect(await thunderjar(scenario("0203"), ["show", RUNNING])).toEqual({
      stdout: `Execution  <ULID>
Test case  example
Task       is-prime
Started    2026-10-03 09:05
Status     running
Matrix     1 permutation × 1 iteration

No container runs recorded.
`,
      stderr: "",
      exitCode: 0,
    });
  });

  test("<execution> <container run>: its parameters, how the agent ran, each measure as stored, and each metric's score, or why it has none", async () => {
    expect(await thunderjar(scenario("0203"), ["show", BASELINE, "6-3"])).toEqual({
      stdout: `Container run  6-3
Execution      <ULID>  (is-prime-baseline)
Permutation    6  (050f83dc), iteration 3
Postrun image  thunderjar-postrun:<ULID>-6-3
Ran at         2026-10-01 10:32

Parameters
  baseImage      node20                                     f71eef28
  codeState      baseline                                   e7d31463
  promptSet      glurk                                      cd14120b
  harnessModel   fake-harness-alpha@1.0.0/fake-model-small  7cf14b84
  initialPrompt  terse                                      4bd07001

Harness      fake-harness-alpha 1.0.0
Model        fake-model-small  (fake-model-small-001)
Duration     0:32
Exit         0
Result file  33 bytes

Measures
  isPrimeShape     {exitCode: 1, stdout: "", stdoutTruncated: false}
  isPrimeTests     skipped  (no file matches **/isPrime.ts)
  isPrimeTsExists  false
  tsIgnoreCount    skipped  (no file matches **/*.ts)

Metrics
  isPrimeShape.comments        not applicable
  isPrimeShape.lines ↓         not applicable
  isPrimeShape.singleExport ↑  not applicable
  isPrimeTests.passRate ↑      no measure
  isPrimeTests.passed ↑        no measure
  isPrimeTsExists.exists       false
  tsIgnoreCount.count          no measure
`,
      stderr: "",
      exitCode: 0,
    });
  });

  test("<container run> errored while measuring, and exited non-zero", async () => {
    const { stdout: errored } = await thunderjar(scenario("0203"), ["show", BASELINE, "2-4"]);
    const { stdout: failed } = await thunderjar(scenario("0203"), ["show", TWO_HARNESSES, "2-1"]);

    expect(errored).toContain(
      "  isPrimeTests     errored while measuring  (isPrime.test.ts didn't run against isPrime.ts: error: Unexpected end of file)\n",
    );
    expect(failed).toContain("Exit         3\nResult file  none\n");
  });

  test("<execution> with a run that timed out lists it below the table, measured all the same; with token costs, their means", async () => {
    const { stdout, exitCode } = await thunderjar(scenario("0203"), ["show", TIMED_OUT]);

    expect(exitCode).toBe(0);
    expect(stdout).toEndWith(`
     harnessModel                                runs   isPrimeShape.comments   isPrimeShape.lines ↓   isPrimeShape.singleExport ↑   isPrimeTests.passRate ↑   isPrimeTests.passed ↑   isPrimeTsExists.exists   tsIgnoreCount.count   tokens (mean)   cost (mean)
 1   fake-harness-alpha@1.0.0/fake-model-small   1/1    2.0                     3.0                    1/1                           0.6                       3.0                     1/1                      1.0                   not reported    —
 2   fake-harness-beta@1.0.0/fake-model-large    1/1    1.0                     2.0                    1/1                           1.0                       5.0                     1/1                      0.0                   9,300           $0.045

! Agents that didn't end cleanly:
  1-1  timed out after <duration>

* Left out:
  1-1  tokens  not reported  (absent)
`);
  });

  test("<execution> recorded before token costs were has no columns for them", async () => {
    const { stdout } = await thunderjar(scenario("0203"), ["show", BASELINE]);

    expect(stdout).not.toContain("tokens");
  });

  test("<container run> that timed out says so, with how long it ran before it was killed", async () => {
    const { stdout, exitCode } = await thunderjar(scenario("0203"), ["show", TIMED_OUT, "1-1"]);

    expect(exitCode).toBe(0);
    expect(stdout).toContain("Duration     10:00\nExit         timed out after <duration>\nResult file  none\n\nReply\n  none  (the agent left no result file)\n\nToken costs\n  none  (absent)\n\nMeasures\n");
  });

  test("<container run> recorded with a reply shows it, under the agent's run", async () => {
    const { stdout, exitCode } = await thunderjar(scenario("0203"), ["show", TIMED_OUT, "2-1"]);

    expect(exitCode).toBe(0);
    expect(stdout).toContain(`
Exit         0
Result file  88 bytes

Reply
  I wrote isPrime.ts, and tested it up to 100.

Token costs
  model                 input  output  cache write  cache read  cost
  fake-model-large-001  9,000  300     0            0           $0.045

Measures
`);
  });

  test("<container run> can be its postrun image", async () => {
    expect((await thunderjar(scenario("0203"), ["show", BASELINE, `thunderjar-postrun:${BASELINE}-1-1`])).stdout).toStartWith(
      "Container run  1-1\n",
    );
  });

  test("an unknown execution is an error", async () => {
    expect(await thunderjar(scenario("0203"), ["show", "nope"])).toEqual({
      stdout: "",
      stderr: "Error: No execution nope recorded. List them with `thunderjar executions`.\n",
      exitCode: 1,
    });
  });

  test("an unknown container run is an error", async () => {
    expect(await thunderjar(scenario("0203"), ["show", BASELINE, "9-9"])).toEqual({
      stdout: "",
      stderr: "Error: Execution <ULID> has no container run 9-9.\n",
      exitCode: 1,
    });
  });

  test("--data-dir reads the store there; a permutation without container runs says so, and with none varying, every parameter shows", async () => {
    const data = await copyOfStore();
    changeStore(data, "DELETE FROM container_runs_v2 WHERE execution_id = $id AND permutation = 1 AND iteration = 1", { id: TWO_HARNESSES });

    const { stdout, exitCode } = await thunderjar(scenario("0203"), ["show", TWO_HARNESSES, "--data-dir", data]);

    expect(stdout).toEndWith(`
     baseImage | codeState | promptSet | harnessModel | initialPrompt               runs   isPrimeShape.comments   isPrimeShape.lines ↓   isPrimeShape.singleExport ↑   isPrimeTests.passRate ↑   isPrimeTests.passed ↑   isPrimeTsExists.exists   tsIgnoreCount.count
 1   no container runs
 2   node20 | baseline | snerk | fake-harness-beta@1.0.0/fake-model-large | plain   1/1    –*                      –*                     –*                            –*                        –*                      0/1                      –*

! Agents that didn't end cleanly:
  2-1  exited 3, no result file

* Left out:
  2-1  isPrimeShape.comments      not applicable
  2-1  isPrimeShape.lines         not applicable
  2-1  isPrimeShape.singleExport  not applicable
  2-1  isPrimeTests               skipped  (no file matches **/isPrime.ts)
  2-1  tsIgnoreCount              skipped  (no file matches **/*.ts)
`);
    expect(exitCode).toBe(0);
  });

  test("a run that exited non-zero shows why: the last line of its stderr below the table, and its stderr's tail on its own", async () => {
    const data = await copyOfStore();
    const stderr = [...Array.from({ length: 24 }, (_, i) => `retrying ${i + 1}`), "Error: unknown model fake-model-large", ""].join("\n");
    await changeRuns(data, TWO_HARNESSES, 2, (run) => ({ ...run, harnessStderr: stderr }));

    const table = await thunderjar(scenario("0203"), ["show", TWO_HARNESSES, "--data-dir", data]);
    const run = await thunderjar(scenario("0203"), ["show", TWO_HARNESSES, "2-1", "--data-dir", data]);

    expect(table.stdout).toContain("! Agents that didn't end cleanly:\n  2-1  exited 3, no result file  Error: unknown model fake-model-large\n");
    expect(run.stdout).toContain(`
Exit         3
Result file  none
Stderr       ${new TextEncoder().encode(stderr).length} bytes

Stderr
  … 5 lines before
${Array.from({ length: 19 }, (_, i) => `  retrying ${i + 6}`).join("\n")}
  Error: unknown model fake-model-large

`);
  });

  test("an execution whose postrun images were all purged says so in one line below the table, its measures still aggregated", async () => {
    const data = await copyOfStore();
    await sqliteStore(storeFileIn(data), { project: "fixture-0203" }).markPostrunsPurged(TWO_HARNESSES, PURGE);

    const { stdout, exitCode } = await thunderjar(scenario("0203"), ["show", TWO_HARNESSES, "--data-dir", data]);

    expect(stdout).toContain(" 1   fake-harness-alpha@1.0.0/fake-model-small   1/1    2.0                     3.0                    1/1                           0.6 ");
    expect(stdout).toEndWith(`
Postrun images purged:
  all 2 runs  2026-11-19 09:00, from the image store  (held leaked keys)
`);
    expect(exitCode).toBe(0);
  });

  test("an execution with some postrun images purged lists them, a line per purge", async () => {
    const data = await copyOfStore();
    const store = sqliteStore(storeFileIn(data), { project: "fixture-0203" });
    await store.markPostrunsPurged(BASELINE, PURGE, [{ permutation: 1, iteration: 2 }, { permutation: 3, iteration: 5 }]);
    await store.markPostrunsPurged(BASELINE, { purgedAt: "2026-11-18T23:59:00.000Z", from: "daemon" }, [{ permutation: 8, iteration: 1 }]);

    const { stdout } = await thunderjar(scenario("0203"), ["show", BASELINE, "--data-dir", data]);

    expect(stdout).toEndWith(`
Postrun images purged:
  1-2, 3-5  2026-11-19 09:00, from the image store  (held leaked keys)
  8-1       2026-11-18 23:59, from the local daemon
`);
  });

  test("a container run whose postrun image was purged says when, where from and why, beside it; --json has it", async () => {
    const data = await copyOfStore();
    await sqliteStore(storeFileIn(data), { project: "fixture-0203" }).markPostrunsPurged(BASELINE, { ...PURGE, from: "both" }, [{ permutation: 6, iteration: 3 }]);

    const run = await thunderjar(scenario("0203"), ["show", BASELINE, "6-3", "--data-dir", data]);
    const record = JSON.parse((await thunderjar(scenario("0203"), ["show", BASELINE, "6-3", "--data-dir", data, "--json"])).stdout);
    const summary = JSON.parse((await thunderjar(scenario("0203"), ["show", BASELINE, "--data-dir", data, "--json"])).stdout);

    expect(run.stdout).toContain(`
Postrun image  thunderjar-postrun:<ULID>-6-3
Purged         2026-11-19 09:00, from the local daemon and the image store  (held leaked keys)
Ran at         2026-10-01 10:32
`);
    expect(record.postrunPurge).toEqual({ ...PURGE, from: "both" });
    expect(summary.permutations.map(({ purged }: { purged: unknown[] }) => purged)).toEqual([
      [],
      [],
      [],
      [],
      [],
      [{ run: "6-3", ...PURGE, from: "both" }],
      [],
      [],
    ]);
  });

  test("a container run recorded before purges were, or never purged, has no purge", async () => {
    const { stdout } = await thunderjar(scenario("0203"), ["show", BASELINE, "6-3", "--json"]);

    expect(JSON.parse(stdout).postrunPurge).toBeUndefined();
  });

  test("<container run> recorded with its test case's env and secretEnv shows them, values for env, names only for secretEnv; one recorded before shows neither", async () => {
    const data = await copyOfStore();
    await changeRuns(data, TWO_HARNESSES, 2, (run) => ({ ...run, env: { NODE_ENV: "test", GREETING: "hello, world" }, secretEnv: ["DATABASE_URL"] }));

    const withEnv = await thunderjar(scenario("0203"), ["show", TWO_HARNESSES, "2-1", "--data-dir", data]);
    const before = await thunderjar(scenario("0203"), ["show", TWO_HARNESSES, "1-1", "--data-dir", data]);

    expect(withEnv.stdout).toContain(`  initialPrompt  plain                                     18bd401a

Environment
  NODE_ENV      test
  GREETING      hello, world
  DATABASE_URL  secret, from the shell: not recorded

Harness      fake-harness-beta 1.0.0
`);
    expect(before.stdout).not.toContain("Environment");
    expect(JSON.parse((await thunderjar(scenario("0203"), ["show", TWO_HARNESSES, "2-1", "--data-dir", data, "--json"])).stdout)).toMatchObject({
      env: { NODE_ENV: "test", GREETING: "hello, world" },
      secretEnv: ["DATABASE_URL"],
    });
  });

  test("<container run> recorded with the variables its harness gave its agent shows their names only", async () => {
    const data = await copyOfStore();
    await changeRuns(data, TWO_HARNESSES, 2, (run) => ({ ...run, harnessEnv: ["CLAUDE_CODE_OAUTH_TOKEN"] }));

    const { stdout } = await thunderjar(scenario("0203"), ["show", TWO_HARNESSES, "2-1", "--data-dir", data]);

    expect(stdout).toContain(`
Environment
  CLAUDE_CODE_OAUTH_TOKEN  the harness's, from the shell: not recorded

Harness      fake-harness-beta 1.0.0
`);
  });

  test("<container run> recorded with secrets found in its postrun image says which, where, and that they're exposed if it was pushed; one without says nothing", async () => {
    const data = await copyOfStore();
    const found = [
      { name: "OPENROUTER_API_KEY", files: 4, paths: ["/root/.bash_history", "/workspace/.env", "/workspace/agent.log", "/workspace/notes.md"] },
      { name: "DATABASE_URL", files: 1, paths: ["/workspace/.env"] },
    ];
    await changeRuns(data, TWO_HARNESSES, 2, (run) => ({ ...run, secretsFound: found }));

    const withSecrets = await thunderjar(scenario("0203"), ["show", TWO_HARNESSES, "2-1", "--data-dir", data]);
    const without = await thunderjar(scenario("0203"), ["show", TWO_HARNESSES, "1-1", "--data-dir", data]);

    expect(withSecrets.stdout).toContain(`  initialPrompt  plain                                     18bd401a

Secrets in its postrun image
  OPENROUTER_API_KEY  4 files: /root/.bash_history, /workspace/.env, /workspace/agent.log, …
  DATABASE_URL        1 file: /workspace/.env
  Its postrun image holds these secrets' values in its files. If it was pushed, treat them as exposed, and rotate them.

Harness      fake-harness-beta 1.0.0
`);
    expect(without.stdout).not.toContain("Secrets");
  });

  test("<container run> whose postrun image couldn't be searched for secrets says so, and why", async () => {
    const data = await copyOfStore();
    await changeRuns(data, TWO_HARNESSES, 2, (run) => ({ ...run, secretSearchFailed: "it took longer than 120s" }));

    const { stdout } = await thunderjar(scenario("0203"), ["show", TWO_HARNESSES, "2-1", "--data-dir", data]);

    expect(stdout).toContain(`
Secrets in its postrun image
  not searched  (it took longer than <duration>): it may hold one

Harness      fake-harness-beta 1.0.0
`);
  });

  test("<execution> with secrets found in a postrun image says which, in which run, and --json carries them", async () => {
    const data = await copyOfStore();
    const found = [{ name: "OPENROUTER_API_KEY", files: 1, paths: ["/workspace/.env"] }];
    await changeRuns(data, TWO_HARNESSES, 2, (run) => ({ ...run, secretsFound: found }));

    const table = await thunderjar(scenario("0203"), ["show", TWO_HARNESSES, "--data-dir", data]);
    const json = JSON.parse((await thunderjar(scenario("0203"), ["show", TWO_HARNESSES, "--data-dir", data, "--json"])).stdout);

    expect(table.stdout).toContain(`
! Postrun images that hold a secret's value in their files:
  2-1  OPENROUTER_API_KEY  1 file: /workspace/.env
  If one was pushed, treat its secrets as exposed, and rotate them.
`);
    expect(json.permutations[1].secretsFound).toEqual([{ run: "2-1", ...found[0] }]);
    expect(json.permutations[0]).not.toHaveProperty("secretsFound");
  });

  test("--data-dir reads a container run outside any project", async () => {
    const store = `${scenario("0203")}/.thunderjar/.data`;
    // Outside the repo, whose own .thunderjar/ would otherwise be found above it, and its project read.
    await using outside = await copyScenarioProject("0101", { outsideRepo: true });

    const { stdout, exitCode } = await thunderjar(outside.dir, ["show", BASELINE, "1-1", "--data-dir", store]);

    expect(stdout).toStartWith("Container run  1-1\n");
    expect(exitCode).toBe(0);
  });

  test("metrics are the store's: editing a measurement in the project changes nothing shown", async () => {
    await using copy = await copyScenarioProject("0203");
    const file = `${copy.dir}/.thunderjar/parameters/tasks/is-prime/measurements/isPrimeTests.ts`;
    await Bun.write(file, (await Bun.file(file).text()).replace("  },\n});", '    allPassed: { score: (v) => v.passed === v.total, stat: "count" },\n  },\n});'));

    const edited = await thunderjar(copy.dir, ["show", TIMED_OUT]);
    const unedited = await thunderjar(scenario("0203"), ["show", TIMED_OUT]);

    expect(edited.stdout).toBe(unedited.stdout);
    expect(edited.stdout).not.toContain("allPassed");
  });

  test("a run scored under another metrics hash is outdated: left out of every metric, its costs and timings still shown; a purged one says it can't be remeasured", async () => {
    const data = await copyOfStore();
    changeStore(data, "UPDATE container_runs_v2 SET metrics_hash = 'older' WHERE execution_id = $id AND permutation = 2", { id: TIMED_OUT });
    await sqliteStore(storeFileIn(data), { project: "fixture-0203" }).markPostrunsPurged(TIMED_OUT, PURGE, [{ permutation: 2, iteration: 1 }]);
    changeStore(data, "UPDATE container_runs_v2 SET metrics_hash = 'older' WHERE execution_id = $id AND permutation = 1", { id: BASELINE });

    const { stdout, exitCode } = await thunderjar(scenario("0203"), ["show", TIMED_OUT, "--data-dir", data]);

    expect(stdout).toContain(" 2   fake-harness-beta@1.0.0/fake-model-large    1/1    –*                      –*                     –*                            –*                        –*                      –*                       –*                    9,300           $0.045\n");
    expect(stdout).toContain(`
Outdated, so left out of every metric: scored under another metrics hash, or never scored:
  2-1  purged: can't be remeasured
`);
    expect(stdout).toContain("Metrics    c8e3f16a  (1 other group of this task's runs: pick one with --metrics-hash)\n");
    expect((await thunderjar(scenario("0203"), ["show", TIMED_OUT, "2-1", "--data-dir", data])).stdout).toContain(
      "  isPrimeTsExists.exists       outdated  (scored under another metrics hash; purged, so it can't be remeasured)\n",
    );
    expect(exitCode).toBe(0);
  });

  test("--metrics-hash shows another group of the task's runs, by a prefix of its hash; one the task hasn't is an error", async () => {
    const data = await copyOfStore();
    changeStore(data, "UPDATE container_runs_v2 SET metrics_hash = 'older' WHERE execution_id = $id AND permutation = 2", { id: TIMED_OUT });

    const older = await thunderjar(scenario("0203"), ["show", TIMED_OUT, "--data-dir", data, "--metrics-hash", "old"]);
    const missing = await thunderjar(scenario("0203"), ["show", TIMED_OUT, "--data-dir", data, "--metrics-hash", "nope"]);

    expect(older.stdout).toContain("Metrics    older  (1 other group of this task's runs: pick one with --metrics-hash)\n");
    expect(older.stdout).toContain("Outdated, so left out of every metric: scored under another metrics hash, or never scored:\n  1-1  remeasure or rescore it to compare\n");
    expect(missing).toEqual({ stdout: "", stderr: "Error: Task is-prime has no runs scored under metrics hash nope.\n", exitCode: 1 });
  });

  test("a run measured with older collectors than its harness's latest gets an asterisk, in the table and on its own", async () => {
    const data = await copyOfStore();
    changeStore(data, "UPDATE harnesses SET collectors_version = 2 WHERE harness = 'fake-harness-beta'");

    const table = await thunderjar(scenario("0203"), ["show", TIMED_OUT, "--data-dir", data]);
    const run = await thunderjar(scenario("0203"), ["show", TIMED_OUT, "2-1", "--data-dir", data]);

    expect(table.stdout).toContain(" 2   fake-harness-beta@1.0.0/fake-model-large    1/1*   ");
    expect(table.stdout).toContain("\n* Measured with older collectors than their harness's latest:\n  2-1  collectors version unknown, latest v2\n");
    expect(run.stdout).toContain("  isPrimeShape*     ");
    expect(run.stdout).toContain("  * collectors version unknown, latest v2: remeasure it to read the latest\n");
  });

  test("a row that can't be read is an error naming the store", async () => {
    const data = await copyOfStore();
    changeStore(data, "UPDATE container_runs_v2 SET detail = '{ \"env\": ' WHERE execution_id = $id AND permutation = 1 AND iteration = 1", { id: TWO_HARNESSES });

    const { stdout, stderr, exitCode } = await thunderjar(scenario("0203"), ["show", TWO_HARNESSES, "--data-dir", data], {
      paths: { "<DATA>": data },
    });

    expect(stdout).toBe("");
    expect(stderr).toMatch(/^Error: Can't read <DATA>\/runs\.sqlite: .+\n$/);
    expect(exitCode).toBe(1);
  });
});

describe("0101 empty project", () => {
  test("without a .thunderjar/ folder there's no store to read", async () => {
    // Outside the repo, whose own .thunderjar/ would otherwise be found above it.
    await using copy = await copyScenarioProject("0101", { outsideRepo: true });
    const { stdout, stderr, exitCode } = await thunderjar(copy.dir, ["show", BASELINE]);

    expect(stdout).toBe("");
    expect(stderr).toBe("Error: No .thunderjar/ folder in <PROJECT> or any folder above it. Run `thunderjar init` first.\n");
    expect(exitCode).toBe(1);
  });
});

describe("an execution run with overrides", () => {
  test("says so, below its matrix", async () => {
    const data = await copyOfStore();
    const store = sqliteStore(storeFileIn(data), { project: "fixture-0203" });
    const running = (await store.listExecutions()).find(({ executionId }) => executionId === RUNNING)!;
    await store.recordExecution({ ...running, overrides: { promptSet: ["glurk"], iterations: 3 } });

    const { stdout, exitCode } = await thunderjar(scenario("0203"), ["show", RUNNING, "--data-dir", data]);

    expect(exitCode).toBe(0);
    expect(stdout).toContain("\nMatrix     1 permutation × 1 iteration\nOverrides  --prompt-set glurk --iterations 3\n");
  });
});
