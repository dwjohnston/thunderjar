/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Model: claude-opus-5-5
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

// Makes sure the runtime has every pre-run image the manifest needs: pulled, or built, and stored.
import { prerunRepository } from "../../execution/images.ts";
import { inParallel } from "../../execution/inParallel.ts";
import { buildPrerunImage } from "../../execution/prerunBuilds.ts";
import { moduleLogger } from "../../log/logger.ts";
import { type ImageBuildStatus, setImageStatus, updateRun } from "../../services/ApplicationState/ApplicationState.ts";
import { runsFrom } from "../plan/plan.ts";
import { timed } from "../timed/timed.ts";
import type { Dependencies, Manifest, PlannedPermutation, TestCaseConfig } from "../types.ts";

const log = moduleLogger("runNext");

/** Makes each of a manifest's pre-run images ready in the runtime, one at a time, as asked. */
export type ImagePreparer = {
  /** One per image: permutations that build the same image share it. In plan order. */
  images: PlannedPermutation[];
  /** Asks the runtime, and the image store, which images they already have. Once: later calls share the answer. */
  inspect(): Promise<void>;
  /**
   * Makes the image with this hash ready: pulled, or built, and pushed to the image store if there
   * is one. Inspects first if that hasn't been done. Throws its error if it can't, after marking it failed.
   */
  ensure(imageHash: string, progress?: (status: "building" | "pulling" | "pushing") => void): Promise<void>;
};

/**
 * The host checks which images the image store has; the runtime pulls those, and builds and pushes
 * the rest. Without an image store, the runtime builds those it doesn't have.
 *
 * After `forceQuit`, `ensure` builds or pulls nothing: the image is `skipped`.
 *
 * `config` is here for what building needs and the manifest leaves out: each Dockerfile, and the
 * project's files.
 */
export function createImagePreparer(
  manifest: Manifest,
  config: TestCaseConfig,
  deps: Pick<Dependencies, "hostDocker" | "runtimeDocker" | "state" | "clock" | "tracer" | "interrupts">,
): ImagePreparer {
  const { hostDocker, runtimeDocker, state } = deps;
  const { forceQuit } = deps.interrupts;
  const images = [...new Map(manifest.permutations.map((permutation) => [permutation.imageHash, permutation])).values()];
  const byHash = new Map(images.map((image) => [image.imageHash, image]));
  const set = (permutation: PlannedPermutation, status: ImageBuildStatus) => state.update(updateRun((run) => setImageStatus(run, runsFrom(permutation), status)));
  const dockerfileOf = new Map(config.permutations.map(({ permutation }) => [permutation.imageHash, permutation]));

  // What the runtime already has, asked once for each repository.
  let inspected: Promise<[Set<string>, Set<string>]> | undefined;
  const inspect = () =>
    (inspected ??= deps.tracer.span("inspect images", { attributes: { "thunderjar.images": images.length } }, () =>
      Promise.all([
        runtimeDocker.imagesIn(prerunRepository(manifest.imagePrefix)),
        manifest.imageStore === null ? new Set<string>() : runtimeDocker.imagesIn(manifest.imageStore),
      ]),
    ));

  const ensure = async (image: PlannedPermutation, progress: (status: "building" | "pulling" | "pushing") => void) => {
    if (forceQuit.aborted) return set(image, "skipped");
    const [built, pulled] = await inspect();
    const { prerunImage, storedPrerunImage: reference } = image;
    const build = async () => {
      if (built.has(prerunImage)) return;
      set(image, "building");
      progress("building");
      const permutation = dockerfileOf.get(image.imageHash);
      if (permutation === undefined) throw new Error(`No Dockerfile for ${prerunImage}: the manifest isn't this config's.`);
      await timed(deps, "build", () => buildPrerunImage(config.root, { permutation, image: prerunImage }, {}, config.build, runtimeDocker), prerunImage);
    };
    try {
      if (reference === undefined) {
        await build();
      } else if (pulled.has(reference)) {
        log.info({ reference }, "prerun image already in the runtime");
      } else if (await hostDocker.inRegistry(reference)) {
        set(image, "pulling");
        progress("pulling");
        await timed(deps, "pullPrerun", () => runtimeDocker.pull(reference), prerunImage);
      } else {
        await build();
        set(image, "pushing");
        progress("pushing");
        // Pushing it tags it as `reference` in the runtime, which is what its containers start from.
        await timed(deps, "pushPrerun", () => runtimeDocker.push(prerunImage, reference), prerunImage);
      }
      set(image, "ready");
    } catch (error) {
      set(image, "failed");
      throw error;
    }
  };

  for (const image of images) set(image, "checking");
  return {
    images,
    inspect: async () => {
      await inspect();
    },
    ensure: (imageHash, progress = () => {}) => {
      const image = byHash.get(imageHash);
      if (image === undefined) return Promise.reject(new Error(`No pre-run image ${imageHash} in the manifest.`));
      return deps.tracer.span("prerun image", { key: image.prerunImage, attributes: { "thunderjar.prerun_image": image.prerunImage } }, () => ensure(image, progress));
    },
  };
}

/**
 * Makes every pre-run image the manifest needs ready, up to the manifest's build concurrency at
 * once. Once one fails, no more start, and its error is thrown: a DockerUnavailableError,
 * DockerBuildError, DockerPushError, DockerPullError or ConfigError.
 */
export async function ensureImages(
  manifest: Manifest,
  config: TestCaseConfig,
  deps: Pick<Dependencies, "hostDocker" | "runtimeDocker" | "state" | "clock" | "tracer" | "interrupts">,
): Promise<void> {
  if (manifest.permutations.length === 0) return;
  const preparer = createImagePreparer(manifest, config, deps);
  await preparer.inspect();
  await inParallel(
    preparer.images.map((image) => () => preparer.ensure(image.imageHash)),
    manifest.buildConcurrency,
  );
}
