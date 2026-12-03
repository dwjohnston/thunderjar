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

## What result.json looks like

Whatever the agent writes: Thunderjar doesn't parse it, the harness's `collectReply` and `collectTokenCosts` do. The two shapes the presets read:

### Claude Code: one JSON object

From `claude -p --output-format json`, trimmed. `collectReply` returns its `result`; `collectTokenCosts` reads `modelUsage`.

```json
{
  "type": "result",
  "subtype": "success",
  "is_error": false,
  "num_turns": 1,
  "result": "pong",
  "total_cost_usd": 0.044372,
  "usage": { "input_tokens": 11078, "output_tokens": 3, "cache_read_input_tokens": 0 },
  "modelUsage": {
    "deepseek-chat": { "inputTokens": 11078, "outputTokens": 3, "costUSD": 0.044372 }
  },
  "session_id": "c5a5115f-92c5-4a9d-80a3-d746259612b9"
}
```

Transforms into:

```ts
// collectReply
"pong"

// collectTokenCosts
{
  outcome: "collected",
  models: [
    {
      model: "deepseek-chat",
      inputTokens: 11078,
      outputTokens: 3,
      cacheCreationTokens: 0,
      cacheReadTokens: 0,
      costUsd: 0.044372,
      costBasis: "unknown",
    },
  ],
  apiDurationMs: 1293,
}
```

### OpenCode and Copilot: JSON lines

One event per line, despite the `.json` name. OpenCode's, from `opencode run --format json`:

```jsonl
{"type":"step_start","timestamp":1,"sessionID":"ses_1","part":{"type":"step-start"}}
{"type":"text","timestamp":2,"sessionID":"ses_1","part":{"type":"text","text":"Let me look first."}}
{"type":"step_finish","timestamp":3,"sessionID":"ses_1","part":{"type":"step-finish","cost":0.002,"tokens":{"input":1000,"output":20,"reasoning":5,"cache":{"read":0,"write":500}}}}
```

`collectReply` returns the text of the last step, after the last `step_start`. `collectTokenCosts` reads the tokens from each `step_finish`.

Copilot's lines are its own events, plus one `thunderjar.usage` line its run script appends.

Transforms into, for model `openrouter/openai/gpt-6.1-sol`:

```ts
// collectReply
"Let me look first."

// collectTokenCosts: reasoning tokens are added to output, 20 + 5
{
  outcome: "collected",
  models: [
    {
      model: "openrouter/openai/gpt-6.1-sol",
      inputTokens: 1000,
      outputTokens: 25,
      cacheReadTokens: 0,
      cacheCreationTokens: 500,
      costUsd: 0.002,
      costBasis: "list",
    },
  ],
}
```

When the costs can't be read, `collectTokenCosts` returns `{ outcome: "unavailable", reason: "unparseable" }`, or `reason: "notReported"` when the agent reported no tokens, e.g. it crashed before its first model call.

Real examples are beside each preset, in `src/helpers/harness/*/`, e.g. `claudeCode.deepseek.result.json` and `opencode.result.jsonl`.
