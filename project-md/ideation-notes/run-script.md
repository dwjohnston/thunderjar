<!--
🤖
This file was created with AI

Harness: Claude Code
Model: claude-opus-5-5
Supervising engineer: David Johnston

Humans: add your notes here
-->

# The run script

`/thunderjar/thunderjar-run.sh` is the one thing a container run executes. The harness's `applyParameter` writes it into the prerun image, usually with `writeRunScript`.

## How it's run

Each container run starts a container from the prerun image and runs a small wrapper around the script ([src/execution/runScript.ts](../../src/execution/runScript.ts)):

1. It records the start time in `/thunderjar/run.json`.
2. It deletes any old `/thunderjar/result.json`, so a result always comes from this run.
3. It prints a start marker. The initial prompt's `timeoutSeconds` counts from here.
4. It runs `sh /thunderjar/thunderjar-run.sh`, sending standard error to `/thunderjar/stderr.log`.
5. It records the finish time and exit code in `/thunderjar/run.json`.

The script runs:

- as the image's user, e.g. `node` after the harness's `USER node`
- in the image's working directory, normally `/workspace`, unless the initial prompt sets `WORKDIR`

If the script is still running when the timeout is reached, the container is killed. Either way, the container is then committed into the postrun image, and the measurements run against that.

## What it can expect to exist

| What | Where | Written by |
|---|---|---|
| The code | `/workspace` | Code state |
| Prompt files (`AGENTS.md`, skills, …) | In `/workspace` | Prompt set |
| The prompt | `/thunderjar/prompt.txt` | Initial prompt, e.g. `writePrompt` |
| The model ID | `/thunderjar/model.txt` | Harness, e.g. `writeModel(ctx.modelId)` |
| The agent, installed | Wherever the harness put it | Harness |
| API keys and tokens | Environment variables | Passed in by name, from the harness's `requiredEnv` |

Read the prompt and model from their files, e.g. `"$(cat /thunderjar/prompt.txt)"`, rather than putting them in the script, so quotes and newlines reach the agent unchanged. `$(…)` drops the file's final newline.

## What it should leave behind

- **`/thunderjar/result.json`**: the agent's output, e.g. Claude Code's `--output-format json`. The harness's `collectReply` and `collectTokenCosts` read it, and so do measurements that look at the reply. The name ends in `.json`, but the content is whatever the agent writes: OpenCode and Copilot write JSON lines.
- **The agent's changes to `/workspace`**: committed or not. The postrun image keeps them, for measurements and for `thunderjar checkout`.
- **Its exit code**: recorded in `/thunderjar/run.json`. A non-zero code is recorded, not retried.

It may also leave other files the harness's collectors read, e.g. Claude Code's session transcripts for `collectSkillsInvoked`, or Copilot's usage file, which its run script appends to `result.json`.

## A minimal run script

```sh
#!/bin/sh
my-agent --model "$(cat /thunderjar/model.txt)" --prompt "$(cat /thunderjar/prompt.txt)" --json > /thunderjar/result.json
```

`writeRunScript(command)` adds the `#!/bin/sh` line and makes the file executable.
