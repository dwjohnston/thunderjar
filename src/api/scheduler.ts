/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Model: claude-opus-5-5
 * Session Id: session_01LCLeLjwKRuN66i2N9D8YCG
 * Supervising engineer: Claude
 *
 *
 * Humans: add your notes here
 *
 *
 */

// A scheduler the user writes: Thunderjar calls `schedule(state, actions)` with the execution as it
// is now, and carries out the actions it returns. See project-md/ideation-notes/scheduler-config.md.

export type PrerunImageStatus = "not-built" | "building" | "ready" | "failed";

/** `failed`: it crashed or timed out. `abandoned`: it never started, or Ctrl+C stopped it. */
export type ContainerRunStatus = "not-run" | "running" | "completed" | "failed" | "abandoned";

export type SchedulerPrerunImage = {
  /** The hash of the image's content: the `prerunImageId` of each container run that starts from it. */
  readonly id: string;
  /** Its name in the daemon it's built in. */
  readonly image: string;
  readonly status: PrerunImageStatus;
};

export type SchedulerContainerRun = {
  readonly runId: string;
  readonly permutationHash: string;
  /** Counts from 1. */
  readonly iteration: number;
  readonly prerunImageId: string;
  readonly status: ContainerRunStatus;
  /** Epoch ms. Absent until it starts. */
  readonly startedAt?: number;
};

/** A permutation of the test case: what its container runs have in common. */
export type SchedulerPermutation = {
  /** The `permutationHash` of each of its container runs. */
  readonly hash: string;
  /** The harness/model pair, e.g. "opencode-1.19.5/openrouter/z-ai/glm-5.3:free". */
  readonly harnessModel: string;
  /** The pair's harness, e.g. "opencode-1.19.5". */
  readonly harness: string;
  /** The harness's version, e.g. "1.19.5". */
  readonly harnessVersion: string;
  /** The model, as the harness is given it, e.g. "openrouter/z-ai/glm-5.3:free". */
  readonly modelId: string;
  /** The names of the API key variables its containers get, e.g. ["OPENROUTER_API_KEY"]. */
  readonly apiKeys: readonly string[];
  /** Each axis's parameter, by axis: baseImage, codeState, promptSet, harnessModel, initialPrompt. */
  readonly parameters: Readonly<Record<string, string>>;
  readonly task: string;
};

/** An extra action Thunderjar is still carrying out. */
export type ExtraActionInProgress = { readonly name: string; readonly args: readonly unknown[] };

/** What Thunderjar always gives `schedule`. */
export type BuiltInSchedulerState = {
  /** Epoch ms. */
  readonly now: number;
  /** One per image, in plan order. */
  readonly prerunImages: readonly SchedulerPrerunImage[];
  /** In plan order. */
  readonly containerRuns: readonly SchedulerContainerRun[];
  /** In plan order. A container run's is the one whose `hash` is its `permutationHash`. */
  readonly permutations: readonly SchedulerPermutation[];
  /** How many post-run images are waiting to upload. */
  readonly uploadBacklog: number;
  readonly extraActionsInProgress: readonly ExtraActionInProgress[];
};

/** What `schedule` returns: a description of something for Thunderjar to do. */
export type SchedulerAction =
  | { readonly kind: "buildImage"; readonly prerunImageId: string }
  | { readonly kind: "startContainerRun"; readonly runId: string }
  | { readonly kind: "sleep"; readonly ms: number }
  | { readonly kind: "extra"; readonly name: string; readonly args: readonly unknown[] };

/** What Thunderjar always gives `schedule` to describe actions with. */
export type BuiltInSchedulerActions = {
  /** Pulls the image, or builds it, and pushes it to the image store if there is one. */
  buildImage(image: Pick<SchedulerPrerunImage, "id">): SchedulerAction;
  /** Runs it, then collects, measures, records and uploads it. */
  startContainerRun(run: Pick<SchedulerContainerRun, "runId">): SchedulerAction;
  /** Calls `schedule` again after `ms`, or sooner if something changes, in place of the default sleep. */
  sleep(ms: number): SchedulerAction;
};

/** Values Thunderjar reads every `every` ms, and adds to the state under their key. */
export type ExtraStateDeclaration = Record<string, { every: number; read: () => unknown }>;

/** Functions Thunderjar runs when `schedule` returns them, added to the actions under their key. */
export type ExtraActionsDeclaration = Record<string, (...args: never[]) => unknown>;

export type SchedulerState<S extends ExtraStateDeclaration> = BuiltInSchedulerState & {
  readonly [K in keyof S]: Awaited<ReturnType<S[K]["read"]>>;
};

export type SchedulerActions<A extends ExtraActionsDeclaration> = BuiltInSchedulerActions & {
  readonly [K in keyof A]: (...args: Parameters<A[K]>) => SchedulerAction;
};

/** `false`, `null` and `undefined` are skipped, so an action can sit behind `&&`. */
export type ScheduledAction = SchedulerAction | false | null | undefined;

export type SchedulerDeclaration<S extends ExtraStateDeclaration = ExtraStateDeclaration, A extends ExtraActionsDeclaration = ExtraActionsDeclaration> = {
  extraState?: S;
  extraActions?: A;
  /** Called with the execution as it is now. Returns what should happen next. */
  schedule(state: SchedulerState<S>, actions: SchedulerActions<A>): readonly ScheduledAction[];
};

/** Any scheduler, whatever its extra state and actions: what a config holds. Only Thunderjar calls its `schedule`. */
export type AnySchedulerDeclaration = {
  extraState?: ExtraStateDeclaration;
  extraActions?: ExtraActionsDeclaration;
  schedule(state: never, actions: never): readonly ScheduledAction[];
};

/** The keys extra state and actions can't take: they're the built-ins'. */
export const BUILT_IN_STATE_KEYS: readonly string[] = ["now", "prerunImages", "containerRuns", "permutations", "uploadBacklog", "extraActionsInProgress"];
export const BUILT_IN_ACTION_KEYS: readonly string[] = ["buildImage", "startContainerRun", "sleep"];

/**
 * Wraps a scheduler for `declareConfig`'s `scheduler`, so its extra state and actions are typed.
 *
 * ```ts
 * scheduler: declareScheduler({
 *   extraState: { freeMemoryBytes: { every: 5_000, read: readFreeMemory } },
 *   extraActions: { notify: async (message: string) => postToSlack(message) },
 *   schedule: (state, actions) => [actions.sleep(5_000)],
 * }),
 * ```
 */
export function declareScheduler<S extends ExtraStateDeclaration = Record<never, never>, A extends ExtraActionsDeclaration = Record<never, never>>(
  declaration: SchedulerDeclaration<S, A>,
): SchedulerDeclaration<S, A> {
  return declaration;
}

export type PipelinedSchedulerOptions = {
  /** The most container runs at once. */
  concurrency: number;
  /** The most images building at once. Default 1. */
  builds?: number;
  /** How long a permutation's first container run has on its own, to write the prompt cache, before its others start. Default 5000. */
  cacheWarmupMs?: number;
  /** No container run starts while more post-run images than this wait to upload. Default 4. */
  uploadBacklogCap?: number;
};

/**
 * A ready-made scheduler that starts each container run as soon as its own image is ready, rather
 * than once every image is.
 *
 * - Images build in plan order, `builds` at a time.
 * - Container runs start in plan order, `concurrency` at a time, skipping ahead past one whose image isn't ready yet.
 * - A permutation's first container run gets `cacheWarmupMs` on its own, or until it finishes, before its others start.
 */
export function pipelinedScheduler(options: PipelinedSchedulerOptions): SchedulerDeclaration<Record<never, never>, Record<never, never>> {
  const { concurrency, builds = 1, cacheWarmupMs = 5_000, uploadBacklogCap = 4 } = options;
  return declareScheduler({
    schedule(state, actions) {
      const building = state.prerunImages.filter((image) => image.status === "building").length;
      const toBuild = state.prerunImages.filter((image) => image.status === "not-built").slice(0, Math.max(0, builds - building));

      const ready = new Set(state.prerunImages.filter((image) => image.status === "ready").map((image) => image.id));
      const running = state.containerRuns.filter((run) => run.status === "running").length;
      const lead = new Map<string, SchedulerContainerRun>();
      for (const run of state.containerRuns) if (run.status !== "not-run" && !lead.has(run.permutationHash)) lead.set(run.permutationHash, run);
      const warmedUp = (run: SchedulerContainerRun) => {
        const first = lead.get(run.permutationHash);
        if (first === undefined) return true; // it leads
        return first.status !== "running" || state.now - (first.startedAt ?? state.now) >= cacheWarmupMs;
      };

      const toStart: SchedulerContainerRun[] = [];
      if (state.uploadBacklog <= uploadBacklogCap) {
        for (const run of state.containerRuns) {
          if (running + toStart.length >= concurrency) break;
          if (run.status !== "not-run" || !ready.has(run.prerunImageId)) continue;
          if (toStart.some((other) => other.permutationHash === run.permutationHash) || !warmedUp(run)) continue;
          toStart.push(run);
        }
      }

      return [...toBuild.map(actions.buildImage), ...toStart.map(actions.startContainerRun)];
    },
  });
}
