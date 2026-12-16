---
"thunderjar": patch
---

A scheduler starts the pushes and measurement runs too. A container run ends at its commit; `state.postrunImages` and `state.measurementRuns` list what it leaves, and `actions.pushPostrunImage` and `actions.startMeasurementRun` start them. A container run's status is now `running` (its agent), `committing`, then `completed`, `crashed` or `timedOut`. `state.uploadBacklog` is gone: count the post-run images that are `ready`.
