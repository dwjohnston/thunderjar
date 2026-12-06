---
"thunderjar": patch
---

`show` and `view` read metrics and task descriptions from the store, not the project's code. A task's runs are grouped by complete metrics hash, and the newest group is shown; pick another with `show --metrics-hash` or the viewer's picker. Runs outside it are outdated: their metrics are blank, their costs and timings shown. Purged runs have a `purged` badge. Harnesses declare a `collectorsVersion`, stored on each measure, and a run measured with older collectors gets an asterisk. `remeasure` takes a new pass of every measurement. A Postgres store needs `thunderjar db migrate` for migration 5, its viewer views of metrics.
