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

A sketch of what a user writes to schedule an execution themselves. The scheduler's logic is left blank: this only shows where it goes and what it gets.

## The idea

Thunderjar calls the scheduler with the current state of the execution and some helpers, and the scheduler returns what it wants done next.

```mermaid
flowchart LR
  S[State as it is now] --> F["scheduler(state, helpers)"]
  F --> A[Actions]
  A --> T[Thunderjar carries them out]
  T --> S
```

- The state says what is built, running, measured and so on.
- Helpers either read something, e.g. the host's free memory, or describe an action, e.g. building an image. Thunderjar carries the actions out.
- Thunderjar calls the scheduler again each time something changes, and on a timer.

## Example configuration

```ts
// .thunderjar/thunderjar.config.ts
import { declareConfig, declareScheduler } from "thunderjar";

export default declareConfig({
  scheduler: declareScheduler(
    async (state, helpers) => {
      // Look at `state`, read what you need through `helpers`,
      // and return the actions you want to happen next.
      return [];
    },
    {
      // Optional: replace any read helper with your own function, or a fixed value.
      helpers: {},
    },
  ),
});
```

## Still to decide

- The state's exact shape and statuses.
- Which helpers exist, and which of them can be replaced.
- What Thunderjar does by default after a container finishes: collect, measure, record, upload.
