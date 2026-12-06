// The image store, the registry repository `thunderjar.config.ts` names. With `imageStore: null`,
// images stay in the Docker daemon they're built in and nothing here runs.
//
// Pushing needs the user's `docker login` for the registry. It's checked before anything is built
// or run, so a missing login fails in seconds, not after the container runs.
import type { ImageStore } from "./declarations.ts";
import { registryHost } from "./config/projectConfig.ts";
import { DockerLoginError } from "../services/Docker/dockerCli.ts";
import type { Services } from "../services/Services.ts";

/** Thrown when Docker has no valid login for the image store's registry. */
export class ImageStoreLoginError extends Error {
  constructor(
    readonly repository: string,
    readonly host: string,
    readonly reason: string,
  ) {
    super(`Can't push to ${repository}: no valid Docker login for ${host} (${reason}). Run \`docker login ${host}\`.`);
  }
}

/**
 * Checks that images can be pushed to `imageStore`: that the host's Docker holds a valid login for
 * its registry. Does nothing for `null`. Throws an ImageStoreLoginError, or a DockerUnavailableError.
 */
export async function checkImageStore({ hostDocker }: Pick<Services, "hostDocker">, imageStore: ImageStore | null): Promise<void> {
  if (imageStore === null) return;
  const host = registryHost(imageStore.repository);
  try {
    await hostDocker.checkLogin(host);
  } catch (error) {
    if (error instanceof DockerLoginError) throw new ImageStoreLoginError(imageStore.repository, host, error.message);
    throw error;
  }
}
