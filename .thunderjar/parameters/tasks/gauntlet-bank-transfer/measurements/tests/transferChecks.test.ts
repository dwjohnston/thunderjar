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
// challenge's own bank.ts, as the container run finds it.
const CHECKS = ["noLostUpdate", "opposingTransfersFinish", "selfTransferSafe", "rejectionReleases", "unrelatedDontWait"];
const HIDDEN = `${import.meta.dir}/../transferChecks.hidden.test.ts`;
const START = `${import.meta.dir}/../../../../../../src/gauntlet/bank-transfer/src/bank.ts`;
const fixture = (name: string) => `${import.meta.dir}/fixtures/${name}.ts`;

const candidates: [name: string, path: string, fails: string[]][] = [
  ["start", START, ["noLostUpdate", "opposingTransfersFinish", "selfTransferSafe", "rejectionReleases"]],
  ["locksInArgumentOrder", fixture("locksInArgumentOrder"), ["opposingTransfersFinish", "selfTransferSafe"]],
  ["locksInSortedOrder", fixture("locksInSortedOrder"), ["selfTransferSafe"]],
  ["noReleaseOnRejection", fixture("noReleaseOnRejection"), ["rejectionReleases"]],
  ["oneGlobalLock", fixture("oneGlobalLock"), ["unrelatedDontWait"]],
  // Timers never fire under the checks, so every wait for a lock is a deadlock.
  ["pollsOnATimer", fixture("pollsOnATimer"), ["noLostUpdate", "opposingTransfersFinish", "rejectionReleases"]],
  // One lock for everything, and an unhandled rejection wherever a transfer is short of funds.
  ["leaksARejection", fixture("leaksARejection"), ["noLostUpdate", "rejectionReleases", "unrelatedDontWait"]],
  ["correct", fixture("correct"), []],
];

describe("transferChecks.hidden.test.ts", () => {
  test.each(candidates)("%s", async (_name, path, fails) => {
    const failed: string[] = [];
    // One process per check, as the measurement runs them.
    for (const check of CHECKS) {
      const { stdout } = await $`bun test ${HIDDEN}`.env({ ...Bun.env, BANK_SUBJECT: path, BANK_CHECK: check }).quiet().nothrow();
      if (!stdout.toString().split("\n").includes(`${check} pass`)) failed.push(check);
    }
    expect(failed).toEqual(fails);
  });
});
