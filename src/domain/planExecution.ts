// Laying out one execution of a test case: each permutation, in plan's order, with its prerun
// image, and inside it each iteration: one container run, with its postrun image. What each runs
// is baked into the prerun image: its /thunderjar/thunderjar-run.sh. Nothing is run here.
import type {
  BaseImageDeclaration,
  HarnessDeclaration,
  InitialPromptDeclaration,
  TestCaseDeclaration,
  TokenCostCollector,
} from "./declarations.ts";
import type { Services } from "../services/Services.ts";
import { PARAMETERS } from "./config/projectLayout.ts";
import { loadDeclaration } from "./config/declarationFile.ts";
import { type Problem, problemsError } from "./config/problems.ts";
import { type HashedPermutation, parsePair } from "./config/permutations.ts";
import { type HashDeps, hashPermutations } from "./hashPermutations.ts";
import { requiredEnvOf } from "./config/requiredEnv.ts";
import { envOf, secretEnvOf } from "./config/testCaseEnv.ts";
import { DEFAULT_IMAGE_PREFIX, postrunImage, prerunImage } from "./images.ts";

export { PROMPT_PATH, RESULT_PATH } from "./runScript.ts";

export type PlannedIteration = {
  /** Counts from 1. */
  number: number;
  postrunImage: string;
};

export type PlannedPermutation = {
  /** Counts from 1, in plan's order. */
  number: number;
  permutation: HashedPermutation;
  prerunImage: string;
  /** The names of the environment variables its harness needs, of each `oneOf` the one set, passed into each of its containers. */
  env: string[];
  /** The test case's `env`: variables set, with these values, in each of its agent containers. */
  testCaseEnv: Record<string, string>;
  /** The test case's `secretEnv`: more names passed into each of its agent containers, as `env` is. */
  secretEnv: string[];
  /** Its base image's `runOptions`, added to the `docker run` of each of its agent containers. */
  runOptions: string[];
  /** How long its run script may run, from its initial prompt, before it's killed. */
  timeoutSeconds: number;
  /** Its harness, for its `collectReply`. */
  harness: HarnessDeclaration;
  /** Its harness's `collectTokenCosts`, or one that reports none. */
  collectTokenCosts: TokenCostCollector;
  /** Its harness's version, and the pair's model ID, as `collectTokenCosts` gets them. */
  version: string;
  modelId: string;
  iterations: PlannedIteration[];
};

export type PlannedExecution = {
  executionId: string;
  permutations: PlannedPermutation[];
};

/** The token costs of a harness without `collectTokenCosts`. */
export const NOT_REPORTED: TokenCostCollector = () => ({ outcome: "unavailable", reason: "notReported" });

/** What a permutation's harness, harness model pair and initial prompt are, loaded. */
type Loaded = {
  baseImage: BaseImageDeclaration;
  harness: HarnessDeclaration;
  collectTokenCosts: TokenCostCollector;
  version: string;
  modelId: string;
  initialPrompt: InitialPromptDeclaration;
};

/** `permutation`'s harness and initial prompt, or undefined after adding to `problems` (`loadTestCase` already checked the files). */
async function loadHarness(deps: HashDeps, root: string, task: string, permutation: HashedPermutation, problems: Problem[]): Promise<Loaded | undefined> {
  const { harness: name } = parsePair(permutation.harnessModel);
  const [baseImage, harness, initialPrompt] = (await Promise.all([
    loadDeclaration(deps, root, `${PARAMETERS}/baseImages/${permutation.baseImage}/index.ts`, "declareBaseImage", problems),
    loadDeclaration(deps, root, `${PARAMETERS}/harnessModels/${name}/index.ts`, "declareHarness", problems),
    loadDeclaration(deps, root, `${PARAMETERS}/tasks/${task}/initial-prompts/${permutation.initialPrompt}.ts`, "declareInitialPrompt", problems),
  ])) as [BaseImageDeclaration?, HarnessDeclaration?, InitialPromptDeclaration?];
  if (!baseImage || !harness || !initialPrompt) return undefined;
  const collectTokenCosts = harness.collectTokenCosts ?? NOT_REPORTED;
  return { baseImage, harness, collectTokenCosts, version: harness.version, modelId: permutation.modelId, initialPrompt };
}

/**
 * Every container run of execution `executionId` of `testCase`, a test case of `root` (the
 * `.thunderjar/` folder) already checked by `loadTestCase`, with image names starting `imagePrefix`.
 */
export async function planExecution(
  deps: HashDeps & Pick<Services, "env">,
  root: string,
  testCase: TestCaseDeclaration,
  executionId: string,
  imagePrefix: string = DEFAULT_IMAGE_PREFIX,
): Promise<PlannedExecution> {
  const hashed = await hashPermutations(deps, root, testCase);
  const problems: Problem[] = [];
  const loaded = await Promise.all(hashed.map((permutation) => loadHarness(deps, root, testCase.task, permutation, problems)));
  if (problems.length > 0) throw problemsError(problems);
  return {
    executionId,
    permutations: hashed.map((permutation, p) => {
      const harnessed = loaded[p] as Loaded;
      return {
        number: p + 1,
        permutation,
        prerunImage: prerunImage(permutation.imageHash, imagePrefix),
        env: requiredEnvOf(harnessed.harness, deps.env.variables),
        testCaseEnv: envOf(testCase),
        secretEnv: secretEnvOf(testCase),
        runOptions: harnessed.baseImage.runOptions ?? [],
        timeoutSeconds: harnessed.initialPrompt.timeoutSeconds,
        harness: harnessed.harness,
        collectTokenCosts: harnessed.collectTokenCosts,
        version: harnessed.version,
        modelId: harnessed.modelId,
        iterations: Array.from({ length: testCase.iterations }, (_, i) => ({
          number: i + 1,
          postrunImage: postrunImage(executionId, p + 1, i + 1, imagePrefix),
        })),
      };
    }),
  };
}
