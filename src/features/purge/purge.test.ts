/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Session Id: session_01LCLeLjTC1bzhycPs8knbmL
 * Supervising engineer: Claude
 *
 *
 * Humans: add your notes here
 *
 *
 */

import { describe, expect, test } from "bun:test";
import { FakeClock } from "../../services/Clock/FakeClock.ts";
import { FakeDockerService } from "../../services/Docker/FakeDockerService.ts";
import { RegistryError } from "../../services/Docker/registry.ts";
import { everyPrerun, parseAge, postrunTargets, presentLocally, purgedFrom, purgePreruns, selectionProblem, storeDeleter } from "./purge.ts";
import type { ContainerRunRecord } from "../../services/RunDataStore/RunDataStore.ts";

describe("parseAge", () => {
  test("a whole number and a unit: minutes, hours, days or weeks", () => {
    expect(parseAge("90m")).toBe(90 * 60_000);
    expect(parseAge("12h")).toBe(12 * 3_600_000);
    expect(parseAge("30d")).toBe(30 * 86_400_000);
    expect(parseAge("2w")).toBe(14 * 86_400_000);
  });

  test.each(["", "30", "d", "1.5d", "-1d", "0d", "30 days", "1y"])("%p is not an age", (text) => {
    expect(() => parseAge(text)).toThrow(/is not an age/);
  });
});

describe("selectionProblem", () => {
  const none = { executionIds: [], all: false };

  test("a bare purge is refused: it never means everything", () => {
    expect(selectionProblem(none, "postrun", false)).toBe("Say which images to purge: execution IDs, --test-case <name>, or --all.");
    expect(selectionProblem({ ...none, olderThanMs: 1 }, "postrun", false)).toBeString();
  });

  test("one selector at a time", () => {
    expect(selectionProblem({ executionIds: ["a"], all: true }, "postrun", false)).toBe("Give execution IDs, --test-case or --all: only one of them.");
    expect(selectionProblem({ executionIds: [], testCase: "x", all: true }, "postrun", false)).toBeString();
    expect(selectionProblem({ executionIds: ["a"], all: false }, "postrun", false)).toBeUndefined();
    expect(selectionProblem({ ...none, testCase: "x", olderThanMs: 1 }, "postrun", true)).toBeUndefined();
  });

  test("prerun images only by test case or all, without --older-than or --record-only", () => {
    expect(selectionProblem({ executionIds: ["a"], all: false }, "prerun", false)).toMatch(/^Prerun images are shared between executions/);
    expect(selectionProblem({ executionIds: ["a"], all: false }, "all", false)).toMatch(/^Prerun images are shared/);
    expect(selectionProblem({ ...none, all: true, olderThanMs: 1 }, "prerun", false)).toMatch(/^--older-than/);
    expect(selectionProblem({ ...none, all: true }, "all", true)).toMatch(/^--record-only/);
    expect(selectionProblem({ ...none, testCase: "x" }, "prerun", false)).toBeUndefined();
  });
});

test("postrunTargets: locally by its name and as recorded, in the store only if it was pushed there", () => {
  const record = (postrunImage: string) => ({ executionId: "01e", permutation: 2, iteration: 3, postrunImage }) as ContainerRunRecord;
  const store = { repository: "localhost:5000/acme/images" };

  expect(postrunTargets([record("thunderjar-postrun:01e-2-3")], "thunderjar", store)).toEqual([
    { executionId: "01e", run: "2-3", permutation: 2, iteration: 3, local: ["thunderjar-postrun:01e-2-3"] },
  ]);
  expect(postrunTargets([record("localhost:5000/acme/images:postrun-e01e-h1-i02")], "tj", store)).toEqual([
    {
      executionId: "01e",
      run: "2-3",
      permutation: 2,
      iteration: 3,
      local: ["tj-postrun:01e-2-3", "localhost:5000/acme/images:postrun-e01e-h1-i02"],
      stored: "localhost:5000/acme/images:postrun-e01e-h1-i02",
    },
  ]);
});

test("purgedFrom: wherever it's gone from, deleted, already gone or recorded", () => {
  expect(purgedFrom({ outcome: "deleted" }, { outcome: "absent" })).toBe("both");
  expect(purgedFrom({ outcome: "recorded" }, undefined)).toBe("daemon");
  expect(purgedFrom({ outcome: "failed" }, { outcome: "deleted" })).toBe("imageStore");
  expect(purgedFrom({ outcome: "absent" }, { outcome: "refused" })).toBe("daemon");
  expect(purgedFrom(undefined, { outcome: "failed" })).toBeUndefined();
});

const REPOSITORY = "ghcr.io/acme/images";
const REFUSED = { outcome: "refused", reason: "405 UNSUPPORTED: The operation is unsupported." } as const;

describe("storeDeleter", () => {
  test("deletes through the registry's API, saying so; one already gone is absent", async () => {
    const hostDocker = new FakeDockerService(new FakeClock(), new Set([`${REPOSITORY}:a`]));
    const remove = storeDeleter({ hostDocker });

    expect(await remove(`${REPOSITORY}:a`)).toEqual({ outcome: "deleted", by: "registry" });
    expect(await remove(`${REPOSITORY}:a`)).toEqual({ outcome: "absent", by: "registry" });
  });

  test("once the registry refuses a delete, it isn't asked again: the rest go to the deleteCommand", async () => {
    const hostDocker = new FakeDockerService(new FakeClock()).answerNext("deleteFromRegistry", REFUSED);
    const ran: string[] = [];
    const remove = storeDeleter({ hostDocker, runDeleteCommand: async (reference) => void ran.push(reference) });

    const outcomes = [];
    for (const tag of ["a", "b", "c"]) outcomes.push(await remove(`${REPOSITORY}:${tag}`));

    expect(outcomes).toEqual([1, 2, 3].map(() => ({ outcome: "deleted", by: "deleteCommand" })));
    expect(ran).toEqual(["a", "b", "c"].map((tag) => `${REPOSITORY}:${tag}`));
    expect(hostDocker.calls).toEqual([`deleteFromRegistry ${REPOSITORY}:a`]);
  });

  test("without a deleteCommand, each is refused, with the registry's reason; a failing command is a failure", async () => {
    const refusing = () => new FakeDockerService(new FakeClock()).answerNext("deleteFromRegistry", REFUSED);

    expect(await storeDeleter({ hostDocker: refusing() })(`${REPOSITORY}:a`)).toEqual(REFUSED);
    expect(await storeDeleter({ hostDocker: refusing(), runDeleteCommand: async () => "nope" })(`${REPOSITORY}:a`)).toEqual({
      outcome: "failed",
      reason: "nope",
      by: "deleteCommand",
    });
  });

  test("a registry that can't be reached is a failure, with why, and is asked again for the next", async () => {
    const hostDocker = new FakeDockerService(new FakeClock(), new Set([`${REPOSITORY}:b`])).failNext("deleteFromRegistry", new RegistryError("Can't reach ghcr.io: timed out"));
    const remove = storeDeleter({ hostDocker });

    expect(await remove(`${REPOSITORY}:a`)).toEqual({ outcome: "failed", reason: "Can't reach ghcr.io: timed out" });
    expect(await remove(`${REPOSITORY}:b`)).toEqual({ outcome: "deleted", by: "registry" });
  });
});

describe("prerun images", () => {
  const BOTH = { local: true, store: true };

  test("everyPrerun pairs the host's prerun images with the image store's prerun tags, by hash", async () => {
    const hostDocker = new FakeDockerService(new FakeClock(), new Set([`${REPOSITORY}:prerun-h222`, `${REPOSITORY}:prerun-h333`, `${REPOSITORY}:postrun-e1-h222-i00`]));
    for (const image of ["tj-prerun:111", "tj-prerun:222", "tj-postrun:e1-1-1"]) hostDocker.images.add(image);

    expect(await everyPrerun({ hostDocker }, "tj", { repository: REPOSITORY }, BOTH)).toEqual([
      { local: "tj-prerun:111" },
      { local: "tj-prerun:222", stored: `${REPOSITORY}:prerun-h222` },
      { stored: `${REPOSITORY}:prerun-h333` },
    ]);
    expect(await everyPrerun({ hostDocker }, "tj", { repository: REPOSITORY }, { local: true, store: false })).toEqual([{ local: "tj-prerun:111" }, { local: "tj-prerun:222" }]);
    expect(await everyPrerun({ hostDocker }, "tj", null, BOTH)).toEqual([{ local: "tj-prerun:111" }, { local: "tj-prerun:222" }]);
  });

  test("purgePreruns removes each from the host's daemon, if it's there, and from the image store", async () => {
    const hostDocker = new FakeDockerService(new FakeClock(), new Set([`${REPOSITORY}:prerun-h111`]));
    hostDocker.images.add("tj-prerun:111");
    const deleters = { hostDocker };
    const present = await presentLocally(deleters, ["tj-prerun:111", "tj-prerun:222"]);

    const results = await purgePreruns(
      [{ local: "tj-prerun:111", stored: `${REPOSITORY}:prerun-h111` }, { local: "tj-prerun:222" }],
      { present, deleters, deleteStored: storeDeleter(deleters) },
    );

    expect(present).toEqual(new Set(["tj-prerun:111"]));
    expect(results).toEqual([
      { local: "tj-prerun:111", stored: `${REPOSITORY}:prerun-h111`, localOutcome: { outcome: "deleted" }, storeOutcome: { outcome: "deleted", by: "registry" } },
      { local: "tj-prerun:222", localOutcome: { outcome: "absent" } },
    ]);
    expect(hostDocker.images.size).toBe(0);
    // Asked once for the repository; an image that isn't there isn't asked to be removed.
    expect(hostDocker.calls).toEqual(["imagesIn tj-prerun", "removeImage tj-prerun:111", `deleteFromRegistry ${REPOSITORY}:prerun-h111`]);
  });

  test("an image the daemon won't remove is a failure, naming it", async () => {
    const hostDocker = new FakeDockerService(new FakeClock()).answerNext("removeImage", { outcome: "failed", reason: "image is being used by a running container" });
    const deleters = { hostDocker };

    const results = await purgePreruns([{ local: "tj-prerun:111" }], { present: new Set(["tj-prerun:111"]), deleters, deleteStored: storeDeleter(deleters) });

    expect(results).toEqual([{ local: "tj-prerun:111", localOutcome: { outcome: "failed", reason: "tj-prerun:111: image is being used by a running container" } }]);
  });
});
