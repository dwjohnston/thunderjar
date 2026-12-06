/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Model: claude-opus-5-5
 * Session Id: session_01LCLeLiw2YB851n82Y1sd8t
 * Supervising engineer: David Johnston
 *
 *
 * Humans: add your notes here
 *
 *
 */

// Remeasuring a past container run: its task's measurements, as they are now, taken in a new
// measurement container from its postrun image, as `run` took them, without running its agent again.
import type { Reply } from "../export/declarations.ts";
import type { Measurement } from "./config/measurements.ts";
import { type DockerRuntime, localRuntime } from "../services/Docker/dockerCli.ts";
import type { ContainerRunRecord, RecordedMeasure } from "../services/RunDataStore/RunDataStore.ts";
import { containerName } from "./images.ts";
import { measureContainerRun, withCollectorsVersion } from "./measure.ts";
import { type Collectors, openMeasurementContext, type Recorded, recordedContext } from "./measurementContext.ts";

/**
 * The local daemon, pulling a postrun image it doesn't have: one recorded by its image store
 * reference may only be there.
 */
export const remeasureRuntime = (): DockerRuntime => ({ ...localRuntime(), pull: "missing" });

/** What was recorded of `record` that an instrument can read: as `run` gave it, from the record. */
function recordedOf({ harnessResult, reply, turns }: ContainerRunRecord): Recorded {
  // Recorded before replies were.
  const last: Reply = reply ?? { outcome: "unavailable", reason: "not recorded" };
  return { harnessResult: harnessResult ?? "", reply: last, replies: turns ? turns.map((turn) => turn.reply) : [last] };
}

/**
 * Takes `measurements` of `record`, each that needs one in a measurement container from its
 * postrun image, named after its container run's container, under `imagePrefix`. Its secret
 * variables are passed in by name, from Thunderjar's own environment, as for `run`. Throws a
 * DockerContainerError if a container can't be started, e.g. its postrun image is gone.
 * `collectors` are its harness's `collectSkillsInvoked` and `collectToolCalls`, as it is on disk now, if it has them,
 * and their `collectorsVersion`, stamped on every measure of the new pass. Every measurement is
 * taken again: nothing is carried forward from the run's earlier passes.
 */
export async function remeasureContainerRun(
  record: ContainerRunRecord,
  measurements: Measurement[],
  imagePrefix?: string,
  runtime: DockerRuntime = remeasureRuntime(),
  collectors: Collectors = {},
): Promise<Record<string, RecordedMeasure>> {
  const container = containerName(record.executionId, record.permutation, record.iteration, imagePrefix);
  const recorded = { ...recordedOf(record), ...collectors };
  const secretEnv = [...new Set([...(record.harnessEnv ?? []), ...(record.secretEnv ?? [])])];
  let opened = 0;
  const measures = await measureContainerRun(measurements, async (usesContainer) =>
    usesContainer ? openMeasurementContext(record.postrunImage, `${container}-remeasure-${++opened}`, recorded, runtime, secretEnv) : recordedContext(recorded),
  );
  return withCollectorsVersion(measures, collectors.collectorsVersion);
}

/** Why `record` can't be remeasured, or undefined if it can. */
export function skipReason(record: ContainerRunRecord): string | undefined {
  if (record.execution.failedToStart !== undefined || record.execution.abandoned === "beforeStart") return "never started";
  if (record.execution.abandoned === "running") return "abandoned: no postrun image";
  if (record.postrunPurge !== undefined) return "postrun image purged";
  return undefined;
}

/** `record` with `result` its latest measures, and those it had kept beside them, as an earlier version. */
export const withNewResult = (record: ContainerRunRecord, result: Record<string, RecordedMeasure>): ContainerRunRecord => ({
  ...record,
  result,
  earlierResults: [...(record.earlierResults ?? []), record.result],
});
