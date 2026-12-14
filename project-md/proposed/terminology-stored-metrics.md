<!--
🤖
This file was created with AI

Harness: Claude Code
Session Id: session_01LCLeLiTT6jGrJr2Vhz1YUm
Supervising engineer: David Johnston

Humans: add your notes here

-->

# Proposed terminology: passes, metric hashes and outdated runs

Proposed additions to [the terminology doc](../human-safe-space/terminology.md), for the relational run data store.

- Source: https://github.com/dwjohnston/thunderjar/issues/368
- Nothing here is built yet.

## Measuring passes

A **measuring pass** is one taking of every measurement of a task, for one container run.

- Pass 1 is taken by `run`.
- Each `remeasure` takes a new pass.
- A pass always has every measurement of the task. None are carried over from an earlier pass.
- The **latest pass** is the one shown and compared. Earlier passes are kept as history.

e.g. a run measured by `run`, then remeasured once:

| Pass | Taken by | `todoCount` | `testsPass` |
|---|---|---|---|
| 1 | `run` | 4 | pass |
| 2 | `remeasure` | 3 | pass |

☝️ Retaking a measurement that hasn't changed can still change its answer, e.g. a flaky test file. That's accepted.

## Measures and metric values

A **measure** is what one measurement's instrument returned, in one pass.

A **metric value** is the number or boolean a metric's score function makes from a measure.

- Measures are taken in a measuring container.
- Metric values are worked out from stored measures, with no container.

## The hashes

1. **Measurement hash**
   - Of the instrument, its version, its config and the files it brings.
   - Decides the measure. A change needs a remeasure.
2. **Metric hash**
   - Of the measurement hash, the metric's name, its score function's source text, its stat and `better`.
   - Decides the metric value. A change to the metric alone needs only a rescore.
3. **Complete metrics hash**
   - Of every metric hash of the task's measurements.
   - One per container run: the hash its metric values were scored under.

Descriptions are in none of them.

e.g.

| Edit | Measurement hash | Metric hash |
|---|---|---|
| Change a metric from mean to median | same | new |
| Change the instrument's config | new | new |
| Edit a description | same | same |

⚠️ A metric hash follows the score function's own text, not the helpers or lists it uses. Change one of those and the hash stays the same.

## Rescore and remeasure

**Rescore**: apply the task's metrics, as they are now, to a run's stored measures.

- A database update only.
- Works for a purged run.

**Remeasure**: take a new pass in a measuring container, from the run's postrun image, then score it.

- Needs the postrun image, so a purged run can't be remeasured.

Neither happens on its own. A run's complete metrics hash changes only when someone rescores or remeasures it.

## Comparable and outdated runs

Two container runs are **comparable** when their complete metrics hashes are equal.

There's no stored "current" hash. The viewer groups a task's runs by complete metrics hash, and shows the group of the latest execution by default.

An **outdated** run is one that isn't in the group being shown.

- Its metric cells are blank. Its costs and timings still show.
- A run with a postrun image can be brought back by a rescore or a remeasure.

### Purged runs

A **purged** run follows the same rule.

- It stays comparable while its hash matches.
- Once one of its measurements changes, it's outdated for good.

## Collectors version

Each harness declares a **collectors version**, the way an instrument declares a `version`.

- It's stored on each pass.
- It's in no hash, so it never stops two runs comparing.
- A pass taken at an older version than the highest seen for its harness is marked with an asterisk, which a remeasure clears.
