// `thunderjar/testing`: what a project's tests of its measurements import. The composition root of
// `measure()`: it builds the real services the measuring takes.
import type { DeclaredMeasurement } from "../domain/declarations.ts";
import { createClockService } from "../services/Clock/Clock.ts";
import { createEnvService } from "../services/Env/Env.ts";
import { createFsService } from "../services/Fs/Fs.ts";
import { createProcessService } from "../services/Process/Process.ts";
import { createRandomService } from "../services/Random/Random.ts";
import { type Measured, type MeasureDeps, type MeasureOptions, measureWith } from "./measure.ts";

/** The real services, built the first time a measurement is taken. */
let services: MeasureDeps | undefined;

/**
 * Takes `measurement` over a temporary workspace holding `options.files`, and scores each of its
 * metrics as a run would. The workspace is removed afterwards. Checks file content only: there is
 * no git state, and no Docker.
 */
export function measure<Name extends string>(measurement: DeclaredMeasurement<Name>, options: MeasureOptions = {}): Promise<Measured<Name>> {
  services ??= { fs: createFsService(), process: createProcessService(), env: createEnvService(), random: createRandomService(createClockService()) };
  return measureWith(services, measurement, options);
}
