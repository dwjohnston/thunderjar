<!--
🤖
This file was created with AI

Harness: Claude Code
Model: claude-opus-5-5
Session Id: session_01LCLeLjwKRuN66i2N9D8YCG
Supervising engineer: Claude

Humans: add your notes here
-->

# Scheduler config: example

A sketch of what a user writes to schedule an execution themselves.

## The idea

Thunderjar calls `schedule(state, actions)` with the execution as it is now. The function returns what it wants to happen next.

```mermaid
flowchart LR
  S[State] --> F["schedule(state, actions)"]
  F --> A[Actions]
  A --> T[Thunderjar carries them out]
  T --> S
```

Both arguments have two parts:

| | Built in | Added by the user |
|---|---|---|
| **State** | Thunderjar's own: images, container runs and their statuses | `extraState`: values read on a timer, e.g. the host's free memory |
| **Actions** | Thunderjar's own: build an image, start a container run, sleep | `extraActions`: anything else, e.g. scale up a Fly machine |

- After each call, Thunderjar waits, then calls `schedule` again. How long is set by the built-in `actions.sleep(ms)` if `schedule` returns one, and otherwise by `defaultSchedulerSleepMs` in the config.
- `schedule` is synchronous. Anything slow to read belongs in `extraState`, which Thunderjar reads on its own timer.
- An action returned by `schedule` is a description. Thunderjar carries it out and shows it in progress in the state, so the next call doesn't ask for it again.

## Example configuration

```ts
// .thunderjar/thunderjar.config.ts
import { declareConfig, declareScheduler } from "thunderjar";
import { hostResources } from "thunderjar/scheduler";

export default declareConfig({
  // How long Thunderjar waits between calls to `schedule` when it returns no `sleep`.
  defaultSchedulerSleepMs: 1_000,

  scheduler: declareScheduler({
    // Read on a timer, then added to `state`.
    extraState: {
      freeMemoryBytes: { every: 5_000, read: async () => (await hostResources()).memoryFreeBytes },
      flyMachines: { every: 30_000, read: async () => (await fetchFlyMachines()).length },
    },

    // Added to `actions`. Thunderjar runs them when `schedule` returns them.
    extraActions: {
      addFlyMachine: async () => {
        await createFlyMachine();
      },
      notify: async (message: string) => {
        await postToSlack(message);
      },
    },

    schedule(state, actions) {
      // state.prerunImages, state.containerRuns: built in
      // state.freeMemoryBytes, state.flyMachines: from extraState
      return [
        actions.buildImage(state.prerunImages[0]), // built in
        actions.startContainerRun(state.containerRuns[0]), // built in
        actions.addFlyMachine(), // from extraActions
        actions.notify("Memory is low"), // from extraActions, with an argument
        actions.sleep(5_000), // built in: call `schedule` again in 5 s, instead of the default
      ];
    },
  }),
});
```

`fetchFlyMachines`, `createFlyMachine` and `postToSlack` stand for the user's own code.

## What the types give you

- `state.freeMemoryBytes` is a `number` and `state.flyMachines` a `number`, inferred from each `read`.
- `actions.addFlyMachine()` exists because `extraActions` declares it, and takes the same arguments as the function given.
- `thunderjar/scheduler` exports ready-made readers such as `hostResources`, so most users don't write their own.

## How it was built

The code is in `src/api/scheduler.ts` (the API and `pipelinedScheduler`) and `src/runNext/scheduleLoop/` (the loop). Without a `scheduler`, `run` works as before.

Decisions taken where this note left them open:

- **Waking early:** a change ends a sleep early: an image ready or failed, a container run or extra action finished, or an extra state value read.
- **Several sleeps:** the shortest wins.
- **Extra actions in progress:** Thunderjar tracks them, in `state.extraActionsInProgress`.
- **After a container finishes:** a container run ends at its commit. Its push and its measuring are separate, and the scheduler starts each:
  - `postrunImages` and `measurementRuns` list them once they exist: a post-run image once its container run is committed, a measurement run once its agent has completed, if the task has measurements.
  - `actions.pushPostrunImage` and `actions.startMeasurementRun` start them.
- **Statuses:**
  - `prerunImages`: `not-built`, `building`, `pulling`, `pushing`, `ready`, `failed`.
  - `containerRuns`: `not-run`, `running` (its agent), `committing`, then `completed`, `crashed` or `timedOut`; or `abandoned`.
  - `postrunImages`: `ready`, `pushing`, `pushed`, `failed`, or `local` with no image store.
  - `measurementRuns`: `ready`, `measuring`, `measured`, `failed`.
- **Built-in state:** `now`, `prerunImages`, `containerRuns`, `postrunImages`, `measurementRuns`, `permutations` (each one's harness, model and API key names, so a scheduler can pace runs that share a model) and `extraActionsInProgress`.
- **Ignored actions:** a build of an image that isn't `not-built`, a start of a container run that isn't `not-run` or whose image isn't `ready`, or a push or measurement run that isn't `ready`.
- **The end:** once every container run is final, and so is everything on `postrunImages` and `measurementRuns`. On Ctrl+C, a stop or a stall, pushes and measurement runs not yet started are abandoned too.
- **`false`, `null` and `undefined`** in the returned array are skipped, so an action can sit behind `&&`.
- **An image that fails:** only its own container runs are abandoned. The rest run, then its error is thrown and the execution is failed.
- **Stalls:** if nothing is in progress and `schedule` starts nothing for 10 minutes, the rest are abandoned and the execution fails.

Not built: `thunderjar/scheduler` and its `hostResources` reader. A scheduler reads the host itself for now.
