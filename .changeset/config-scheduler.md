---
"thunderjar": patch
---

Add `scheduler` and `defaultSchedulerSleepMs` to `thunderjar.config.ts`. A scheduler decides what `run` does next: Thunderjar calls its `schedule(state, actions)` with each image's and container run's status, and carries out the actions it returns. `declareScheduler` adds your own `extraState`, values read on a timer, and `extraActions`, functions of your own. `pipelinedScheduler` is a ready-made one that starts each container run as soon as its own image is ready, instead of once every image is. Without a `scheduler`, `run` works as before.
