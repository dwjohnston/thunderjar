// A container run's ID, apart from checkout.ts so the viewer's app can import it: it has no Bun or Docker.
import { abbreviateHash } from "../config/permutations.ts";
import type { ContainerRunRecord } from "../services/RunDataStore/RunDataStore.ts";

/** A container run's iteration as its ID gives it: counting from 0, two digits at least, e.g. `i00`. */
const iterationIndex = (iteration: number) => `i${String(iteration - 1).padStart(2, "0")}`;

/** A container run within its execution: its permutation's abbreviated hash and its iteration, e.g. `h4f9a21c8-i00`. */
export const runInExecution = ({ permutationHash, iteration }: Pick<ContainerRunRecord, "permutationHash" | "iteration">) =>
  `h${abbreviateHash(permutationHash)}-${iterationIndex(iteration)}`;

/** A container run's ID, e.g. `01K4X9J2E8MQZ3V7R5T0WABCDE-h4f9a21c8-i00`. */
export const containerRunId = (record: Pick<ContainerRunRecord, "executionId" | "permutationHash" | "iteration">) =>
  `${record.executionId}-${runInExecution(record)}`;

/** A container run's ID, split into its execution's ID and the run within it, or undefined if it isn't one. */
export function parseContainerRunId(id: string): { executionId: string; hash: string; iteration: number } | undefined {
  const match = /^(.+)-h([0-9a-f]{8})-i(\d{2,})$/.exec(id);
  if (!match) return undefined;
  return { executionId: match[1]!, hash: match[2]!, iteration: Number(match[3]) + 1 };
}

