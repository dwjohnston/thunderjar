---
"thunderjar": patch
---

Scores are stored, under hashes of the metrics that gave them.

- `run` scores each of its container runs as it's recorded, and `remeasure` each run it measures again. The task's description, and the definitions of its measurements and metrics, are stored with them.
- `thunderjar rescore <task>` scores the stored measures of every run of a task by its metrics as they are now, with no container: e.g. after changing a metric from mean to median. Runs whose measurements have changed since need `remeasure`, and are listed.
