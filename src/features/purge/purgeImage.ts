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

// `thunderjar purge image`: deletes the images executions left, from the local Docker daemon and
// the image store, and marks each postrun image purged on its container run's record. It says
// what it would purge and asks first.
import { loadProjectConfig, registryHost } from "../../domain/config/projectConfig.ts";
import { findThunderjarRoot } from "../../domain/config/projectFiles.ts";
import { loadTestCase } from "../../domain/config/testCase.ts";
import { hashPermutations } from "../../domain/hashPermutations.ts";
import { checkImageStore, ImageStoreLoginError } from "../../domain/imageStore.ts";
import { instruments } from "../../instruments/instruments.ts";
import { DockerUnavailableError } from "../../services/Docker/dockerCli.ts";
import { RegistryError } from "../../services/Docker/registry.ts";
import type { ExecutionRecord } from "../../services/RunDataStore/RunDataStore.ts";
import { RunDataStoreError } from "../../services/RunDataStore/RunDataStore.ts";
import type { Services } from "../../services/Services.ts";
import { type Paint, padEnd, visibleLength } from "../../utils/colour.ts";
import { minute, plural } from "../../utils/format.ts";
import { displayPath, resolvePath } from "../../utils/paths.ts";
import { confirm } from "./confirm.ts";
import {
  type Deleters,
  everyPrerun,
  type ImageKind,
  isGone,
  type Outcome,
  type Places,
  type PostrunResult,
  type PostrunTarget,
  postrunTargets,
  presentLocally,
  type PrerunResult,
  type PrerunTarget,
  prerunTargetsOf,
  type PurgePlace,
  purgePostruns,
  purgePreruns,
  type PurgeSelection,
  selectExecutions,
  selectionProblem,
  storeDeleter,
  UnknownExecutionError,
} from "./purge.ts";

export type PurgeImageDeps = Pick<
  Services,
  "displayer" | "io" | "env" | "fs" | "moduleLoader" | "process" | "runDataStore" | "runDataStoreLocation" | "hostDocker" | "clock"
>;

export type PurgeImageOptions = {
  /** The executions of this test case, or with `kind` prerun, the prerun images it builds now. */
  testCase?: string;
  /** Only executions that started longer ago than this, in ms. */
  olderThan?: number;
  all?: boolean;
  kind: ImageKind;
  from: PurgePlace;
  /** Why, recorded with each postrun image purged. */
  reason?: string;
  /** Deletes nothing: only marks the postrun images purged. */
  recordOnly?: boolean;
  /** Doesn't ask first. */
  yes?: boolean;
  dryRun?: boolean;
  imagePrefix: string;
  json?: boolean;
};

/** An execution's postrun images to purge. */
type ExecutionTargets = { execution: ExecutionRecord; targets: PostrunTarget[] };

/** Where `places` are, in words: `the local daemon and ghcr.io/acme/images`. */
const placesText = ({ local, store }: Places, repository: string | undefined) =>
  [local && "the local daemon", store && repository].filter(Boolean).join(" and ");

/** What would be purged: a line per execution, then each prerun image. */
function planLines(executions: ExecutionTargets[], preruns: PrerunTarget[], paint: Paint): string[] {
  const testCaseWidth = Math.max(0, ...executions.map(({ execution }) => execution.testCase.length));
  const lines = executions.map(
    ({ execution, targets }) =>
      `  ${paint.bold(execution.executionId)}  ${padEnd(paint.magenta(execution.testCase), testCaseWidth)}  ${paint.dim(minute(execution.startedAt))}  ${plural(targets.length, "postrun image")}`,
  );
  for (const { local, stored } of preruns) lines.push(`  ${paint.dim("prerun")}  ${[local, stored].filter(Boolean).map((image) => paint.cyan(image!)).join("  ")}`);
  return lines;
}

/** Runs `command` with `reference` added, in `cwd`: undefined if it exited 0, or else why it failed. */
function deleteCommandRunner(command: string[], cwd: string, { process }: Pick<Services, "process">) {
  return async (reference: string): Promise<string | undefined> => {
    let result;
    try {
      result = await process.run([...command, reference], { cwd });
    } catch (error) {
      return `\`${command.join(" ")}\` couldn't be started: ${error instanceof Error ? error.message : String(error)}`;
    }
    if (result.exitCode === 0) return undefined;
    return result.stderr.trim().split("\n").at(-1) || `\`${command.join(" ")}\` exited ${result.exitCode}`;
  };
}

/** A failure, as a row: the image, where, and why. */
const failureRow = (image: string, where: string, outcome: Outcome | undefined, paint: Paint): string[] | undefined =>
  outcome === undefined || isGone(outcome) ? undefined : [paint.cyan(image), where, paint.red(`${outcome.outcome}${outcome.reason === undefined ? "" : `  (${outcome.reason})`}`)];

/**
 * `purge image`: purges the images of the executions `executionIds`, or of those `options` pick,
 * and prints what it did. Returns the exit code.
 */
export async function purgeImage(executionIds: string[], options: PurgeImageOptions, deps: PurgeImageDeps): Promise<number> {
  const cwd = deps.env.cwd;
  const fail = (message: string): number => {
    deps.displayer.printError(message);
    return 1;
  };
  const { kind, from, imagePrefix, recordOnly = false, dryRun = false, json = false } = options;
  const selection: PurgeSelection = {
    executionIds,
    all: options.all === true,
    ...(options.testCase !== undefined && { testCase: options.testCase }),
    ...(options.olderThan !== undefined && { olderThanMs: options.olderThan }),
  };
  const problem = selectionProblem(selection, kind, recordOnly);
  if (problem) return fail(problem);

  const root = await findThunderjarRoot(deps, cwd);
  const { imageStore } = await loadProjectConfig(deps, root);
  if (from === "store" && imageStore === null) return fail("There's no image store to purge from: the config's imageStore is null.");
  const places: Places = { local: from !== "store", store: from !== "local" && imageStore !== null };
  const repository = imageStore?.repository;
  const postruns = kind !== "prerun";
  const preruns = kind !== "postrun";
  // The registry is asked before confirming only to list the store's prerun images.
  const contactsStore = places.store && !recordOnly && (!dryRun || (preruns && selection.all));
  const paint = deps.displayer.paint();

  try {
    if (contactsStore) await checkImageStore(deps, imageStore);

    let executions: ExecutionTargets[] = [];
    let running: ExecutionRecord[] = [];
    const { store, where } = postruns ? { store: deps.runDataStore, where: await deps.runDataStoreLocation() } : { store: undefined, where: "" };
    if (store !== undefined) {
      const selected = await selectExecutions(store, selection, deps.clock.now());
      running = selected.running;
      for (const execution of selected.executions) {
        const targets = postrunTargets(await store.containerRunsOf(execution.executionId), imagePrefix, imageStore);
        if (targets.length > 0) executions.push({ execution, targets });
      }
    }
    let prerunTargets: PrerunTarget[] = [];
    if (preruns && selection.all) prerunTargets = await everyPrerun(deps, imagePrefix, imageStore, places);
    if (preruns && selection.testCase !== undefined) {
      const permutations = await hashPermutations(deps, root, await loadTestCase(deps, instruments, root, selection.testCase));
      prerunTargets = prerunTargetsOf(permutations.map(({ imageHash }) => imageHash), imagePrefix, imageStore, places);
    }

    const postrunCount = executions.reduce((sum, { targets }) => sum + targets.length, 0);
    const plan = { dryRun, recordOnly, places: { local: places.local, store: places.store ? (repository ?? null) : null }, running: running.map(({ executionId }) => executionId) };
    for (const execution of running) deps.displayer.printWarning(`Leaving out ${execution.executionId}: it's still running.`);
    if (postrunCount === 0 && prerunTargets.length === 0) {
      if (json) deps.displayer.printJson({ ...plan, postrun: [], prerun: [] });
      else deps.displayer.print("Nothing to purge.");
      return 0;
    }

    const what = [postrunCount > 0 && `${plural(postrunCount, "postrun image")} of ${plural(executions.length, "execution")}`, prerunTargets.length > 0 && plural(prerunTargets.length, "prerun image")]
      .filter(Boolean)
      .join(", and ");
    deps.displayer.print(`${recordOnly ? "Recording as purged, deleting nothing," : dryRun ? "Would purge" : "Purging"} ${what}, from ${placesText(places, repository)}:`);
    for (const line of planLines(executions, prerunTargets, paint)) deps.displayer.print(line);
    if (recordOnly && store !== undefined) deps.displayer.print(paint.dim(`Recorded in ${displayPath(cwd, where)}.`));

    if (dryRun) {
      if (json) deps.displayer.printJson({ ...plan, postrun: executions.flatMap(({ targets }) => targets), prerun: prerunTargets });
      else deps.displayer.print(paint.dim("Dry run: nothing was purged."));
      return 0;
    }
    if (!options.yes) {
      if (!deps.io.stdin.isTTY) return fail("Not purging without asking, and there's no terminal to ask on. Pass --yes to purge, or --dry-run to see what would be.");
      if (!(await confirm(recordOnly ? "Record them as purged?" : "Purge them?", deps))) {
        deps.displayer.print("Nothing was purged.");
        return 0;
      }
    }
    // Not a dry run, so the login for the store, if it's purged from, was checked before asking.
    const deleters: Deleters = {
      hostDocker: deps.hostDocker,
      ...(imageStore?.deleteCommand !== undefined && { runDeleteCommand: deleteCommandRunner(imageStore.deleteCommand, resolvePath(root, ".."), deps) }),
    };
    const deleteStored = storeDeleter(deleters);
    const localNames = [...executions.flatMap(({ targets }) => targets.flatMap(({ local }) => local)), ...prerunTargets.flatMap(({ local }) => local ?? [])];
    const present = places.local && !recordOnly ? await presentLocally(deps, localNames) : new Set<string>();
    const purgedAt = new Date(deps.clock.now()).toISOString();

    const postrunResults: PostrunResult[] = [];
    for (const { execution, targets } of executions) {
      const results = await purgePostruns(targets, places, { recordOnly, purgedAt, ...(options.reason !== undefined && { reason: options.reason }), present, deleters, deleteStored }, store!);
      postrunResults.push(...results);
      const marked = results.filter(({ recorded }) => recorded !== undefined).length;
      const failed = results.length - results.filter(({ localOutcome, storeOutcome }) => (localOutcome === undefined || isGone(localOutcome)) && (storeOutcome === undefined || isGone(storeOutcome))).length;
      deps.displayer.print(`${paint.bold(execution.executionId)}  ${plural(marked, "run")} marked purged${failed > 0 ? paint.red(`, ${failed} not purged everywhere`) : ""}`);
    }
    const prerunResults: PrerunResult[] = await purgePreruns(prerunTargets, { present, deleters, deleteStored });

    const failures = [
      ...postrunResults.flatMap(({ local, stored, localOutcome, storeOutcome }) => [
        failureRow(local[0]!, "local", localOutcome, paint),
        failureRow(stored ?? "", "store", storeOutcome, paint),
      ]),
      ...prerunResults.flatMap(({ local, stored, localOutcome, storeOutcome }) => [
        failureRow(local ?? "", "local", localOutcome, paint),
        failureRow(stored ?? "", "store", storeOutcome, paint),
      ]),
    ].filter((row): row is string[] => row !== undefined);
    const marked = postrunResults.filter(({ recorded }) => recorded !== undefined).length;
    const prerunsGone = prerunResults.filter(({ localOutcome, storeOutcome }) => (localOutcome === undefined || isGone(localOutcome)) && (storeOutcome === undefined || isGone(storeOutcome))).length;
    deps.displayer.print(
      `${recordOnly ? "Recorded" : "Purged"} ${plural(marked, "postrun image")}${prerunResults.length > 0 ? ` and ${plural(prerunsGone, "prerun image")}` : ""}${failures.length > 0 ? paint.red(`; ${plural(failures.length, "image")} not purged`) : ""}.`,
    );
    if (failures.length > 0) {
      const widths = [0, 1].map((i) => Math.max(...failures.map((row) => visibleLength(row[i]!))));
      for (const row of failures) deps.displayer.print(`  ${row.map((cell, i) => (i < 2 ? padEnd(cell, widths[i]!) : cell)).join("  ")}`);
    }
    if (json) deps.displayer.printJson({ ...plan, postrun: postrunResults, prerun: prerunResults });

    const refused = [...postrunResults, ...prerunResults].find(({ storeOutcome }) => storeOutcome?.outcome === "refused");
    if (refused !== undefined) {
      return fail(
        `${registryHost(repository!)} refused to delete images (${refused.storeOutcome!.reason}), and the image store has no deleteCommand to delete them another way. They're still in ${repository}, and their runs aren't marked as purged from it.`,
      );
    }
    if (failures.length > 0) return fail(`${plural(failures.length, "image")} couldn't be purged: see above, and the log.`);
    return 0;
  } catch (error) {
    if (error instanceof ImageStoreLoginError) return fail(`Can't purge from ${error.repository}: no valid Docker login for ${error.host} (${error.reason}). Run \`docker login ${error.host}\`.`);
    if (error instanceof RunDataStoreError) return fail(`Can't use ${displayPath(cwd, error.path)}: ${error.message}`);
    if (error instanceof DockerUnavailableError || error instanceof RegistryError) return fail(error.message);
    if (error instanceof UnknownExecutionError) return fail(error.message);
    throw error;
  }
}

