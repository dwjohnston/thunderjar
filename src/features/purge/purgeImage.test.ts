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

// `purge image`, with a project, a run data store and Docker all in memory.
import { describe, expect, test } from "bun:test";
import { declareConfig, declareTestCase, sqliteStore } from "../../export/declarations.ts";
import { FakeClock } from "../../services/Clock/FakeClock.ts";
import { FakeDisplayer } from "../../services/Displayer/FakeDisplayer.ts";
import { DockerLoginError } from "../../services/Docker/dockerCli.ts";
import { FakeDockerService } from "../../services/Docker/FakeDockerService.ts";
import { FakeEnv } from "../../services/Env/FakeEnv.ts";
import { FakeIo } from "../../services/Io/FakeIo.ts";
import { FakeProcess } from "../../services/Process/FakeProcess.ts";
import { FakeRunDataStore } from "../../services/RunDataStore/FakeRunDataStore.ts";
import { type ContainerRunRecord, type ExecutionRecord, RunDataStoreError } from "../../services/RunDataStore/RunDataStore.ts";
import { fakeProject, smallProject } from "../../testing/fakeProject.ts";
import { purgeImage, type PurgeImageOptions } from "./purgeImage.ts";

/** Is-prime-baseline: 3 container runs, started 2026-10-01. */
const BASELINE = "01m3vf68s54p5eyn5s3t1ygkdj";
/** Two-harnesses: 2 container runs, 1-1 and 2-1, started 2026-10-02. */
const TWO_HARNESSES = "01m3ygz4g89aqh8yey8em0twpq";
/** Two-harnesses again, started 2026-10-04. */
const LATER = "01m4b2k9x0000000000000000a";
/** Still running, started 2026-10-05. */
const RUNNING = "01m4d7q1x0000000000000000b";
const REPOSITORY = "ghcr.io/acme/images";
const NOW = Date.parse("2026-10-06T00:00:00Z");
const HOUR = 3_600_000;
const local = (id: string, run: string) => `thunderjar-postrun:${id}-${run}`;

const execution = (executionId: string, testCase: string, startedAt: string, status: ExecutionRecord["status"] = "complete") =>
  ({ executionId, testCase, task: "is-prime", startedAt, status, matrix: { shape: [], permutations: 2, iterations: 1 } }) as ExecutionRecord;

const run = (executionId: string, permutation: number, iteration: number, postrunImage = local(executionId, `${permutation}-${iteration}`)) =>
  ({ executionId, permutation, iteration, postrunImage, task: "is-prime" }) as ContainerRunRecord;

/** A project with those four executions recorded. With `imageStore`, two-harnesses' first execution's runs are recorded as pushed there. */
function setUp({ imageStore = null as { repository: string; deleteCommand?: string[] } | null, images = [] as string[], registry = [] as string[], stdin = "pipe" as "pipe" | "terminal" } = {}) {
  const pushed = (permutation: number) => (imageStore === null ? undefined : `${REPOSITORY}:postrun-${permutation}-1`);
  const project = fakeProject({
    ...smallProject(),
    config: declareConfig({ imageStore, runDataStore: sqliteStore({ path: "./.thunderjar/.data/runs.sqlite" }) }),
    testCases: {
      "two-harnesses": declareTestCase({
        baseImage: ["node20"],
        codeState: ["baseline"],
        promptSet: ["tidy"],
        harnessModel: ["fake-harness/small", "fake-harness/large"],
        task: "is-prime",
        initialPrompt: ["plain"],
        iterations: 1,
      }),
    },
  });
  const clock = new FakeClock(NOW);
  const runDataStore = new FakeRunDataStore({
    executions: [
      execution(BASELINE, "is-prime-baseline", "2026-10-01T10:12:00.000Z"),
      execution(TWO_HARNESSES, "two-harnesses", "2026-10-02T14:40:00.000Z"),
      execution(LATER, "two-harnesses", "2026-10-04T08:30:00.000Z", "failed"),
      execution(RUNNING, "two-harnesses", "2026-10-05T09:00:00.000Z", "running"),
    ],
    containerRuns: [
      run(BASELINE, 1, 1),
      run(BASELINE, 1, 2),
      run(BASELINE, 1, 3),
      run(TWO_HARNESSES, 1, 1, pushed(1)),
      run(TWO_HARNESSES, 2, 1, pushed(2)),
      run(LATER, 1, 1),
      run(LATER, 2, 1),
      run(RUNNING, 1, 1),
    ],
  });
  const hostDocker = new FakeDockerService(clock, new Set(registry));
  for (const image of images) hostDocker.images.add(image);
  const deps = {
    ...project,
    clock,
    runDataStore,
    runDataStoreLocation: async () => `${project.root}/.data/runs.sqlite`,
    hostDocker,
    displayer: new FakeDisplayer(),
    io: new FakeIo({ stdin }),
    env: FakeEnv({ cwd: project.dir }),
    process: new FakeProcess(),
  };
  const purge = (executionIds: string[], options: Partial<PurgeImageOptions> = {}) =>
    purgeImage(executionIds, { kind: "postrun", from: "all", imagePrefix: "thunderjar", ...options }, deps);
  const purgesOf = async (id: string) => (await runDataStore.containerRunsOf(id)).map((record) => record.postrunPurge);
  return { ...deps, purge, purgesOf };
}

const PURGED_AT = new Date(NOW).toISOString();

describe("refusals", () => {
  test.each<[string[], Partial<PurgeImageOptions>, string]>([
    [[], {}, "Say which images to purge: execution IDs, --test-case <name>, or --all."],
    [[], { olderThan: 30 * 24 * HOUR }, "Say which images to purge: execution IDs, --test-case <name>, or --all."],
    [[TWO_HARNESSES], { all: true }, "Give execution IDs, --test-case or --all: only one of them."],
    [[TWO_HARNESSES], { kind: "prerun" }, "Prerun images are shared between executions, so --kind prerun needs --test-case or --all, not execution IDs."],
    [[], { all: true, kind: "prerun", olderThan: 24 * HOUR }, "--older-than picks executions by when they started, and prerun images have no such date: use it with --kind postrun."],
    [[], { all: true, kind: "all", recordOnly: true }, "--record-only marks postrun images in the run data store, and prerun images aren't recorded there: use it with --kind postrun."],
    [[], { all: true, from: "store" }, "There's no image store to purge from: the config's imageStore is null."],
    [["nope"], {}, "No execution nope recorded. List them with `thunderjar executions`."],
  ])("%p %p", async (executionIds, options, message) => {
    const { purge, displayer, hostDocker } = setUp();

    expect(await purge(executionIds, options)).toBe(1);
    expect(displayer.errors).toEqual([message]);
    expect(displayer.printed).toEqual([]);
    expect(hostDocker.calls).toEqual([]);
  });

  test("without a terminal to ask on, and without --yes, it says what it would purge, and purges nothing", async () => {
    const { purge, displayer, hostDocker, purgesOf } = setUp({ images: [local(TWO_HARNESSES, "1-1")] });

    expect(await purge([TWO_HARNESSES])).toBe(1);
    expect(displayer.printed).toEqual([
      "Purging 2 postrun images of 1 execution, from the local daemon:",
      `  ${TWO_HARNESSES}  two-harnesses  2026-10-02 14:40  2 postrun images`,
    ]);
    expect(displayer.errors).toEqual(["Not purging without asking, and there's no terminal to ask on. Pass --yes to purge, or --dry-run to see what would be."]);
    expect([...hostDocker.images]).toEqual([local(TWO_HARNESSES, "1-1")]);
    expect(await purgesOf(TWO_HARNESSES)).toEqual([undefined, undefined]);
  });
});

describe("asking, on a terminal", () => {
  test("yes purges", async () => {
    const { purge, displayer, io, hostDocker } = setUp({ images: [local(TWO_HARNESSES, "1-1")], stdin: "terminal" });
    io.stdin.type("y\n");

    expect(await purge([TWO_HARNESSES])).toBe(0);
    expect(displayer.written).toBe("Purge them? [y/N] ");
    expect(hostDocker.images.size).toBe(0);
  });

  test("anything else purges nothing", async () => {
    const { purge, displayer, io, hostDocker, purgesOf } = setUp({ images: [local(TWO_HARNESSES, "1-1")], stdin: "terminal" });
    io.stdin.type("n\n");

    expect(await purge([TWO_HARNESSES], { recordOnly: true })).toBe(0);
    expect(displayer.written).toBe("Record them as purged? [y/N] ");
    expect(displayer.printed.at(-1)).toBe("Nothing was purged.");
    expect(hostDocker.images.size).toBe(1);
    expect(await purgesOf(TWO_HARNESSES)).toEqual([undefined, undefined]);
  });
});

describe("--dry-run", () => {
  test("--test-case with --older-than: only its executions that started before then, counted back from the clock", async () => {
    const { purge, displayer } = setUp();

    // Between the two two-harnesses executions: 2026-10-02 is older, 2026-10-04 isn't.
    expect(await purge([], { testCase: "two-harnesses", olderThan: NOW - Date.parse("2026-10-03T12:00:00Z"), dryRun: true })).toBe(0);
    expect(displayer.printed).toEqual([
      "Would purge 2 postrun images of 1 execution, from the local daemon:",
      `  ${TWO_HARNESSES}  two-harnesses  2026-10-02 14:40  2 postrun images`,
      "Dry run: nothing was purged.",
    ]);
    expect(displayer.errors).toEqual([]);
  });

  test("--all leaves out an execution still running, and says so", async () => {
    const { purge, displayer } = setUp();

    expect(await purge([], { all: true, dryRun: true })).toBe(0);
    expect(displayer.warnings).toEqual([`Leaving out ${RUNNING}: it's still running.`]);
    expect(displayer.printed).toEqual([
      "Would purge 7 postrun images of 3 executions, from the local daemon:",
      `  ${BASELINE}  is-prime-baseline  2026-10-01 10:12  3 postrun images`,
      `  ${TWO_HARNESSES}  two-harnesses      2026-10-02 14:40  2 postrun images`,
      `  ${LATER}  two-harnesses      2026-10-04 08:30  2 postrun images`,
      "Dry run: nothing was purged.",
    ]);
  });

  test("--kind prerun --test-case: the prerun images the test case builds now", async () => {
    const { purge, displayer } = setUp();

    expect(await purge([], { testCase: "two-harnesses", kind: "prerun", dryRun: true })).toBe(0);
    expect(displayer.printed).toHaveLength(4);
    expect(displayer.printed[0]).toBe("Would purge 2 prerun images, from the local daemon:");
    expect(displayer.printed[1]).toMatch(/^ {2}prerun {2}thunderjar-prerun:[0-9a-f]{8}$/);
    expect(displayer.printed[2]).toMatch(/^ {2}prerun {2}thunderjar-prerun:[0-9a-f]{8}$/);
    expect(displayer.printed[1]).not.toBe(displayer.printed[2]);
    expect(displayer.printed[3]).toBe("Dry run: nothing was purged.");
  });

  test("--json: what would be purged", async () => {
    const { purge, displayer } = setUp();

    expect(await purge([TWO_HARNESSES], { dryRun: true, json: true })).toBe(0);
    expect(displayer.printed[0]).toStartWith("Would purge 2 postrun images");
    expect(displayer.json).toEqual([
      {
        dryRun: true,
        recordOnly: false,
        places: { local: true, store: null },
        running: [],
        postrun: [
          { executionId: TWO_HARNESSES, run: "1-1", permutation: 1, iteration: 1, local: [local(TWO_HARNESSES, "1-1")] },
          { executionId: TWO_HARNESSES, run: "2-1", permutation: 2, iteration: 1, local: [local(TWO_HARNESSES, "2-1")] },
        ],
        prerun: [],
      },
    ]);
  });

  test("nothing selected is nothing to purge", async () => {
    const { purge, displayer } = setUp();

    expect(await purge([], { all: true, olderThan: 100_000 * 24 * HOUR, dryRun: true })).toBe(0);
    expect(displayer.printed).toEqual(["Nothing to purge."]);
  });
});

describe("purging", () => {
  test("--yes from the local daemon: removes the images there, counts one already gone as purged, and marks both runs, with the reason, at the clock's time", async () => {
    const { purge, displayer, hostDocker, purgesOf } = setUp({ images: [local(TWO_HARNESSES, "1-1"), local(BASELINE, "1-1")] });

    expect(await purge([TWO_HARNESSES], { yes: true, reason: "held leaked keys" })).toBe(0);
    expect(displayer.errors).toEqual([]);
    expect(displayer.printed.slice(-2)).toEqual([`${TWO_HARNESSES}  2 runs marked purged`, "Purged 2 postrun images."]);
    expect([...hostDocker.images]).toEqual([local(BASELINE, "1-1")]);
    expect(hostDocker.calls.filter((call) => call.startsWith("removeImage"))).toEqual([`removeImage ${local(TWO_HARNESSES, "1-1")}`]);
    expect(await purgesOf(TWO_HARNESSES)).toEqual([1, 2].map(() => ({ purgedAt: PURGED_AT, from: "daemon", reason: "held leaked keys" })));
    expect(await purgesOf(BASELINE)).toEqual([undefined, undefined, undefined]);
  });

  test("an image Docker won't remove isn't marked, and the exit code says so", async () => {
    const { purge, displayer, hostDocker, purgesOf } = setUp({ images: [local(TWO_HARNESSES, "1-1")] });
    hostDocker.answerNext("removeImage", { outcome: "failed", reason: "image is in use" });

    expect(await purge([TWO_HARNESSES], { yes: true })).toBe(1);
    expect(displayer.printed.slice(-3)).toEqual([
      `${TWO_HARNESSES}  1 run marked purged, 1 not purged everywhere`,
      "Purged 1 postrun image; 1 image not purged.",
      `  ${local(TWO_HARNESSES, "1-1")}  local  failed  (${local(TWO_HARNESSES, "1-1")}: image is in use)`,
    ]);
    expect(displayer.errors).toEqual(["1 image couldn't be purged: see above, and the log."]);
    expect(await purgesOf(TWO_HARNESSES)).toEqual([undefined, { purgedAt: PURGED_AT, from: "daemon" }]);
  });

  test("--record-only deletes nothing, and marks the runs", async () => {
    const { purge, displayer, hostDocker, purgesOf, root } = setUp({ images: [local(TWO_HARNESSES, "1-1")] });

    expect(await purge([TWO_HARNESSES], { recordOnly: true, yes: true, reason: "removed by hand" })).toBe(0);
    expect(displayer.printed[0]).toBe("Recording as purged, deleting nothing, 2 postrun images of 1 execution, from the local daemon:");
    expect(displayer.printed).toContain(`Recorded in ${root.replace("/project/", "")}/.data/runs.sqlite.`);
    expect(displayer.printed.at(-1)).toBe("Recorded 2 postrun images.");
    expect([...hostDocker.images]).toEqual([local(TWO_HARNESSES, "1-1")]);
    expect(hostDocker.calls).toEqual([]);
    expect(await purgesOf(TWO_HARNESSES)).toEqual([1, 2].map(() => ({ purgedAt: PURGED_AT, from: "daemon", reason: "removed by hand" })));
  });

  test("running it again is harmless: the runs stay marked", async () => {
    const { purge, purgesOf } = setUp({ images: [local(TWO_HARNESSES, "1-1")] });

    await purge([TWO_HARNESSES], { yes: true });

    expect(await purge([TWO_HARNESSES], { yes: true })).toBe(0);
    expect(await purgesOf(TWO_HARNESSES)).toEqual([1, 2].map(() => ({ purgedAt: PURGED_AT, from: "daemon" })));
  });

  test("--kind prerun --all --from local: every prerun image in the daemon, and no run marked", async () => {
    const { purge, displayer, hostDocker, purgesOf } = setUp({ images: ["thunderjar-prerun:aaaa1111", "thunderjar-prerun:bbbb2222", local(TWO_HARNESSES, "1-1")] });

    expect(await purge([], { all: true, kind: "prerun", from: "local", yes: true })).toBe(0);
    expect(displayer.printed).toEqual([
      "Purging 2 prerun images, from the local daemon:",
      "  prerun  thunderjar-prerun:aaaa1111",
      "  prerun  thunderjar-prerun:bbbb2222",
      "Purged 0 postrun images and 2 prerun images.",
    ]);
    expect([...hostDocker.images]).toEqual([local(TWO_HARNESSES, "1-1")]);
    expect(await purgesOf(TWO_HARNESSES)).toEqual([undefined, undefined]);
  });

  test("a run data store that can't be used is an error, naming it", async () => {
    const { purge, displayer, runDataStore, root } = setUp();
    runDataStore.failure = new RunDataStoreError(`${root}/.data/runs.sqlite`, "it's locked");

    expect(await purge([TWO_HARNESSES], { yes: true })).toBe(1);
    expect(displayer.errors).toEqual(["Can't use .thunderjar/.data/runs.sqlite: it's locked"]);
  });
});

describe("purging from an image store", () => {
  const imageStore = { repository: REPOSITORY };
  const stored = [`${REPOSITORY}:postrun-1-1`, `${REPOSITORY}:postrun-2-1`];
  const REFUSED = { outcome: "refused", reason: "405 UNSUPPORTED: The operation is unsupported." } as const;

  test("deletes each through the registry, and from the daemon, and marks them purged from both", async () => {
    const { purge, displayer, hostDocker, purgesOf } = setUp({ imageStore, registry: [...stored, `${REPOSITORY}:postrun-other`], images: stored });

    expect(await purge([TWO_HARNESSES], { yes: true })).toBe(0);
    expect(displayer.errors).toEqual([]);
    expect(displayer.printed[0]).toBe(`Purging 2 postrun images of 1 execution, from the local daemon and ${REPOSITORY}:`);
    expect(displayer.printed.at(-1)).toBe("Purged 2 postrun images.");
    expect(hostDocker.calls[0]).toBe("checkLogin ghcr.io");
    expect([...hostDocker.registry]).toEqual([`${REPOSITORY}:postrun-other`]);
    expect(hostDocker.images.size).toBe(0);
    expect(await purgesOf(TWO_HARNESSES)).toEqual([1, 2].map(() => ({ purgedAt: PURGED_AT, from: "both" })));
  });

  test("without a login for the store's registry, nothing is purged", async () => {
    const { purge, displayer, hostDocker, purgesOf } = setUp({ imageStore, registry: stored, images: stored });
    hostDocker.failNext("checkLogin", new DockerLoginError("no credentials"));

    expect(await purge([TWO_HARNESSES], { yes: true })).toBe(1);
    expect(displayer.errors).toEqual([`Can't purge from ${REPOSITORY}: no valid Docker login for ghcr.io (no credentials). Run \`docker login ghcr.io\`.`]);
    expect([...hostDocker.images]).toEqual(stored);
    expect([...hostDocker.registry]).toEqual(stored);
    expect(await purgesOf(TWO_HARNESSES)).toEqual([undefined, undefined]);
  });

  test("a registry that refuses deletes, with no deleteCommand: asked once, those stay, marked purged from the daemon only, and it fails", async () => {
    const { purge, displayer, hostDocker, purgesOf } = setUp({ imageStore, registry: stored });
    hostDocker.answerNext("deleteFromRegistry", REFUSED);

    expect(await purge([TWO_HARNESSES], { yes: true })).toBe(1);
    expect(displayer.errors).toEqual([
      `ghcr.io refused to delete images (405 UNSUPPORTED: The operation is unsupported.), and the image store has no deleteCommand to delete them another way. They're still in ${REPOSITORY}, and their runs aren't marked as purged from it.`,
    ]);
    expect(hostDocker.calls.filter((call) => call.startsWith("deleteFromRegistry"))).toHaveLength(1);
    expect([...hostDocker.registry]).toEqual(stored);
    expect(await purgesOf(TWO_HARNESSES)).toEqual([1, 2].map(() => ({ purgedAt: PURGED_AT, from: "daemon" })));
  });

  test("a registry that refuses deletes, with a deleteCommand: the command deletes each, given its reference, in the project's folder", async () => {
    const deleteCommand = ["delete-image", "--force"];
    const { purge, displayer, hostDocker, process, dir } = setUp({ imageStore: { ...imageStore, deleteCommand }, registry: stored });
    hostDocker.answerNext("deleteFromRegistry", REFUSED);
    process.on(({ argv }) => argv[0] === "delete-image", {});

    expect(await purge([TWO_HARNESSES], { yes: true, json: true })).toBe(0);
    expect(process.calls).toEqual(stored.map((reference) => ({ argv: [...deleteCommand, reference], cwd: dir })));
    expect(hostDocker.calls.filter((call) => call.startsWith("deleteFromRegistry"))).toHaveLength(1);
    const { postrun } = displayer.json[0] as { postrun: { storeOutcome: unknown; recorded: unknown }[] };
    expect(postrun.map(({ storeOutcome, recorded }) => [storeOutcome, recorded])).toEqual(
      [1, 2].map(() => [{ outcome: "deleted", by: "deleteCommand" }, { purgedAt: PURGED_AT, from: "both" }]),
    );
  });

  test("a deleteCommand that fails: its last line of stderr is why, and the run isn't marked purged from the store", async () => {
    const { purge, displayer, hostDocker, process, purgesOf } = setUp({ imageStore: { ...imageStore, deleteCommand: ["delete-image"] }, registry: stored });
    hostDocker.answerNext("deleteFromRegistry", REFUSED);
    process.on(({ argv }) => argv[0] === "delete-image", { exitCode: 2, stderr: "looking\nno such image\n" });

    expect(await purge([TWO_HARNESSES], { from: "store", yes: true })).toBe(1);
    expect(displayer.printed.at(-1)).toBe(`  ${stored[1]}  store  failed  (no such image)`);
    expect(displayer.errors).toEqual(["2 images couldn't be purged: see above, and the log."]);
    expect(await purgesOf(TWO_HARNESSES)).toEqual([undefined, undefined]);
  });

  test("--from store leaves the daemon alone, and marks the runs purged from the image store", async () => {
    const { purge, hostDocker, purgesOf } = setUp({ imageStore, registry: stored, images: [local(TWO_HARNESSES, "1-1")] });

    expect(await purge([TWO_HARNESSES], { from: "store", yes: true })).toBe(0);
    expect([...hostDocker.images]).toEqual([local(TWO_HARNESSES, "1-1")]);
    expect(hostDocker.registry.size).toBe(0);
    expect(await purgesOf(TWO_HARNESSES)).toEqual([1, 2].map(() => ({ purgedAt: PURGED_AT, from: "imageStore" })));
  });

  test("--kind prerun --all: every prerun-h tag in the store, and every prerun image in the daemon", async () => {
    const registry = [`${REPOSITORY}:prerun-haaaa1111`, `${REPOSITORY}:prerun-hcccc3333`, `${REPOSITORY}:postrun-1-1`];
    const { purge, displayer, hostDocker } = setUp({ imageStore, registry, images: ["thunderjar-prerun:aaaa1111", "thunderjar-prerun:bbbb2222"] });

    expect(await purge([], { all: true, kind: "prerun", dryRun: true })).toBe(0);
    expect(displayer.printed).toEqual([
      `Would purge 3 prerun images, from the local daemon and ${REPOSITORY}:`,
      `  prerun  thunderjar-prerun:aaaa1111  ${REPOSITORY}:prerun-haaaa1111`,
      "  prerun  thunderjar-prerun:bbbb2222",
      `  prerun  ${REPOSITORY}:prerun-hcccc3333`,
      "Dry run: nothing was purged.",
    ]);
    expect([...hostDocker.registry]).toEqual(registry);
  });
});
