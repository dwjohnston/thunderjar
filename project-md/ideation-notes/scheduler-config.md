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
| **Actions** | Thunderjar's own: build an image, start a container run | `extraActions`: anything else, e.g. scale up a Fly machine |

- Thunderjar calls `schedule` each time something changes, including when an extra state value is read again.
- `schedule` is synchronous. Anything slow to read belongs in `extraState`, which Thunderjar reads on its own timer.
- An action returned by `schedule` is a description. Thunderjar carries it out and shows it in progress in the state, so the next call doesn't ask for it again.

## Example configuration

```ts
// .thunderjar/thunderjar.config.ts
import { declareConfig, declareScheduler } from "thunderjar";
import { hostResources } from "thunderjar/scheduler";

export default declareConfig({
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

## Still to decide

- The built-in state's exact shape and statuses.
- How an extra action shows in progress in the state, so `addFlyMachine` isn't asked for twice while one is being created.
- Whether an extra state value may be read on demand as well as on a timer.
- What Thunderjar does by default after a container finishes: collect, measure, record, upload.
