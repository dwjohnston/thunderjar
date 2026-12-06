// Checking that a runtime can run images from the image store, before a long run finds out it
// can't: a tiny probe image is built and pushed by the host's Docker, then pulled through the runtime's.
import type { ImageStore } from "../../domain/declarations.ts";
import type { Services } from "../../services/Services.ts";

/** The local image the probe is built as. */
export const PROBE_IMAGE = "thunderjar-doctor:probe";

/** Where the probe is pushed, and pulled from: `<repository>:thunderjar-doctor`. */
export const probeReference = (repository: string) => `${repository}:thunderjar-doctor`;

/** The probe's Dockerfile: one small file, so every registry takes it. */
export const PROBE_DOCKERFILE = "FROM scratch\nCOPY probe.txt /probe.txt\n";

export type ProbeHooks = {
  /** Called as each step starts: `build`, `push`, then `pull`, with the image or reference. */
  onStep?: (step: "build" | "push" | "pull", target: string) => void;
  /** Called as each step succeeds. */
  onStepDone?: (step: "build" | "push" | "pull", target: string) => void;
};

/**
 * Builds the probe with the host's Docker, pushes it from there to `imageStore`, and pulls it
 * through the runtime's. Throws a DockerBuildError, DockerPushError or DockerPullError for the
 * step that fails.
 */
export async function probeRuntime(
  { hostDocker, runtimeDocker, fs, process, env, random }: Pick<Services, "hostDocker" | "runtimeDocker" | "fs" | "process" | "env" | "random">,
  imageStore: ImageStore,
  hooks: ProbeHooks = {},
): Promise<void> {
  const reference = probeReference(imageStore.repository);
  const contextDir = `${env.variables.TMPDIR || "/tmp"}/thunderjar-probe-${random.uuid()}`;
  await fs.write(`${contextDir}/Dockerfile`, PROBE_DOCKERFILE);
  await fs.write(`${contextDir}/probe.txt`, "thunderjar doctor\n");
  try {
    hooks.onStep?.("build", PROBE_IMAGE);
    await hostDocker.build(contextDir, PROBE_IMAGE);
    hooks.onStepDone?.("build", PROBE_IMAGE);
  } finally {
    await process.run(["rm", "-rf", contextDir]);
  }
  hooks.onStep?.("push", reference);
  await hostDocker.push(PROBE_IMAGE, reference);
  hooks.onStepDone?.("push", reference);
  hooks.onStep?.("pull", reference);
  await runtimeDocker.pull(reference);
  hooks.onStepDone?.("pull", reference);
}
