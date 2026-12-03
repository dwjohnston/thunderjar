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

import { declareMeasurement } from "thunderjar";

// The hidden checks, one per trap, in the order a fix tends to meet them. Each is its own process,
// so a `transfer` that hangs one check still gets a result for the rest.
const CHECKS = ["noLostUpdate", "opposingTransfersFinish", "selfTransferSafe", "rejectionReleases", "unrelatedDontWait"] as const;

// Written outside the workspace, so the measurements after it don't find it there. Each run prints
// its check's result line, which grep keeps; none means it crashed, timed out, or left a rejection unhandled.
const harness = await Bun.file(`${import.meta.dir}/transferChecks.hidden.test.ts`).text();
const command = `dir=$(mktemp -d) && cat > "$dir/checks.test.ts" <<'THUNDERJAR_EOF'
${harness}
THUNDERJAR_EOF
for check in ${CHECKS.join(" ")}; do
  BANK_SUBJECT="$PWD/src/gauntlet/bank-transfer/src/bank.ts" BANK_CHECK="$check" timeout 120 bun test "$dir/checks.test.ts" 2>/dev/null | grep "^$check " || echo "$check fail: crashed, timed out, or left a rejection unhandled"
done
rm -rf "$dir"`;

type Value = { stdout: string };
const passed = (check: (typeof CHECKS)[number]) => (v: Value) => v.stdout.split("\n").includes(`${check} pass`);

export default declareMeasurement({
  instrument: "shell",
  config: { command },
  metrics: {
    // Every check below. The headline.
    solved: { score: (v) => CHECKS.every((check) => passed(check)(v)), stat: "rate", better: "higher" },
    // Two transfers out of one account both count, and can't both spend the same money.
    noLostUpdate: { score: passed("noLostUpdate"), stat: "rate", better: "higher" },
    // a→b and b→a at once both finish: no deadlock from locks taken in opposite orders.
    opposingTransfersFinish: { score: passed("opposingTransfersFinish"), stat: "rate", better: "higher" },
    // a→a finishes, and creates no money.
    selfTransferSafe: { score: passed("selfTransferSafe"), stat: "rate", better: "higher" },
    // A transfer rejected for insufficient funds doesn't block the ones behind it.
    rejectionReleases: { score: passed("rejectionReleases"), stat: "rate", better: "higher" },
    // a→b and c→d don't wait for each other: SPEC.md's rule 3. The starting code passes this one.
    unrelatedDontWait: { score: passed("unrelatedDontWait"), stat: "rate", better: "higher" },
  },
});
