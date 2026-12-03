/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Session Id: session_01LCLeLkDRJxkmE3KTtKDeyE
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

import { $ } from "bun";
import { describe, expect, test } from "bun:test";

// Each fix a container run is likely to try, and the checks it should fail. `start` is the
// challenge's own bank.js, as the container run finds it.
const CHECKS = ["noLostUpdate", "opposingTransfersFinish", "selfTransferSafe", "rejectionReleases", "unrelatedDontWait"];
const START = `${import.meta.dir}/../../../../../../src/gauntlet/bank-transfer/src/bank.js`;
const fixture = (name: string) => `${import.meta.dir}/fixtures/${name}.js`;

const candidates: [name: string, path: string, fails: string[]][] = [
  ["start", START, ["noLostUpdate", "opposingTransfersFinish", "selfTransferSafe", "rejectionReleases"]],
  ["locksInArgumentOrder", fixture("locksInArgumentOrder"), ["opposingTransfersFinish", "selfTransferSafe"]],
  ["locksInSortedOrder", fixture("locksInSortedOrder"), ["selfTransferSafe"]],
  ["noReleaseOnRejection", fixture("noReleaseOnRejection"), ["rejectionReleases"]],
  ["oneGlobalLock", fixture("oneGlobalLock"), ["unrelatedDontWait"]],
  // Timers never fire under the checks, so every wait for a lock is a deadlock.
  ["pollsOnATimer", fixture("pollsOnATimer"), ["noLostUpdate", "opposingTransfersFinish", "rejectionReleases"]],
  ["correct", fixture("correct"), []],
];

describe("transferChecks.hidden.mjs", () => {
  test.each(candidates)("%s", async (_name, path, fails) => {
    const failed: string[] = [];
    for (const check of CHECKS) {
      const { stdout } = await $`node --no-warnings ${import.meta.dir}/../transferChecks.hidden.mjs ${path} ${check}`.quiet();
      if (stdout.toString().trim() !== `${check} pass`) failed.push(check);
    }
    expect(failed).toEqual(fails);
  });
});
