<!--
🤖
This file was created with AI

Harness: Claude Code
Model: claude-opus-5-5
Supervising engineer: David Johnston

Humans: add your notes here
-->

# A container run's lifecycle

One container run, from its prerun image to its measures. See [run-script.md](./run-script.md) for what the run script expects and leaves behind.

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 450}}}%%
flowchart TD
    prerun[("Prerun image")] --> start["Start the container"]

    subgraph container ["In the container"]
        start --> wrapper["Wrapper: record start in run.json, delete any existing result.json, print start marker"]
        wrapper --> script["sh /thunderjar/thunderjar-run.sh reads prompt.txt and model.txt, writes result.json"]
        script --> stop{"Exited, or timed out?"}
        stop -- "exited" --> finish["Wrapper: record finish and exit code in run.json"]
        stop -- "timed out" --> killed["Killed"]
    end

    subgraph host ["On the host"]
        finish --> read["Copy out run.json, result.json, stderr.log"]
        killed --> read
        read --> commit["Commit the container"]
        commit --> postrun[("Postrun image")]
        postrun --> secrets["Search its files for secret values"]
        secrets --> record["Build the record: collectReply(result) → reply, collectTokenCosts(result) → token costs"]
        record --> store[("Run data store")]
        record --> outcome{"Completed?"}
    end

    outcome -- "crashed or timed out" --> done["Recorded, not measured"]
    postrun -.-> upload["Push to the image store, if one is set"]

    subgraph measure ["In measurement containers, from the postrun image"]
        outcome -- "completed" --> collectors["collectSkillsInvoked and collectToolCalls read transcripts and files"]
        collectors --> measurements["Measurements, e.g. replyMatches, which uses the recorded reply"]
    end

    measurements --> store
```

## Where each harness function runs

| Function | Where | Reads |
|---|---|---|
| `collectReply` | Host, while building the record | The text of `result.json` |
| `collectTokenCosts` | Host, while building the record | The text of `result.json` |
| `collectSkillsInvoked` | Measurement container | Anything in the postrun image, with `ctx.exec` or `ctx.readFile` |
| `collectToolCalls` | Measurement container | Anything in the postrun image |

`collectReply` and `collectTokenCosts` run for every run that started, crashed and timed-out ones included. A failure in either is recorded as "unavailable", and doesn't fail the run.
