<!-- AI-generated draft, from project-md/ideation-notes/lifecycle.md and run-script.md. -->
# A container run's lifecycle

<AiPlaceholder />

A container run is one iteration of one permutation. It starts a container from the permutation's prerun image, runs the agent in it, and saves what's left as a postrun image, which is then measured.

<img class="light-only" src="./container-run-lifecycle.svg" alt="A container run's lifecycle: in the container, on the host, then in measurement containers">
<img class="dark-only" src="./container-run-lifecycle-dark.svg" alt="A container run's lifecycle: in the container, on the host, then in measurement containers">

## 1. Running the agent

The container runs a small wrapper around the harness's run script, `/thunderjar/thunderjar-run.sh`:

1. It records when it started, in `/thunderjar/run.json`.
2. It deletes any existing `/thunderjar/result.json`, so a result is always this run's.
3. It runs the run script, sending its standard error to `/thunderjar/stderr.log`.
4. It records when it finished, and the exit code, in `/thunderjar/run.json`.

The run script runs as the image's user, in its working directory, normally `/workspace`. It reads the prompt from `/thunderjar/prompt.txt` and the model ID from `/thunderjar/model.txt`, and leaves the agent's output at `/thunderjar/result.json`.

The initial prompt's `timeoutSeconds` counts from when the run script starts. A run still going at the timeout is killed.

## 2. Saving the result

Whatever happened, Thunderjar then:

1. Copies `run.json`, `result.json` and `stderr.log` out of the container.
2. Commits the container into the **postrun image**: the code as the agent left it, with everything else in the container.
3. Searches the postrun image's files for the values of secret variables the agent was given.
4. Builds the run's record, and saves it to the run data store. The harness's `collectReply` and `collectTokenCosts` run here, on the text of `result.json`.

With an image store set, the postrun image is also pushed there.

## 3. Measuring

Only completed runs are measured. A run that exited non-zero, or was killed at its timeout, is recorded but not measured.

Each measurement runs in its own container, from the postrun image. The harness's `collectSkillsInvoked` and `collectToolCalls` run there too, as they need the agent's transcripts and files. The measures are saved with the run.

Because the postrun image is kept, a run can be measured again later, with `thunderjar remeasure`, without running the agent again.

## Where each harness function runs

| Function | Where | Reads |
|---|---|---|
| `collectReply` | Host, while building the record | The text of `result.json` |
| `collectTokenCosts` | Host, while building the record | The text of `result.json` |
| `collectSkillsInvoked` | Measurement container | Anything in the postrun image |
| `collectToolCalls` | Measurement container | Anything in the postrun image |

If `collectReply` or `collectTokenCosts` fails, or there's no `result.json`, the reply or token costs are recorded as unavailable, with the reason. The run itself doesn't fail.
