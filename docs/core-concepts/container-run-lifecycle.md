<!-- AI-generated draft, from project-md/ideation-notes/lifecycle.md and run-script.md. -->
# A container run's lifecycle

A container run is one iteration of one permutation. It starts a container from the permutation's prerun image, runs the agent in it, and saves what's left as a postrun image, which is then measured.

<img class="light-only" src="./container-run-lifecycle.svg" alt="A container run's lifecycle: in the container, on the host, then in measurement containers">
<img class="dark-only" src="./container-run-lifecycle-dark.svg" alt="A container run's lifecycle: in the container, on the host, then in measurement containers">

## 1. Running the container 

The container runs a small wrapper around the harness's run script, `/thunderjar/thunderjar-run.sh`:

This will output three artifacts: 

- `/thunderjar/result.json` (from the `thuderjar-run.sh` script). 
- `/thunderjar/run.json`
- `/thunderjar/stderr.log`

`result.json` is harness specific. 


## 2. Saving the result

Whatever happened, Thunderjar then:

1. Copies `run.json`, `result.json` and `stderr.log` out of the container.
2. Commits the container into the **postrun image**: the code as the agent left it, with everything else in the container.
3. Builds the run's record:
    - It uses the harness's `collectReply` and `collectTokenCosts` functions, on the text of `result.json` to termine the final reply of the agent, and to determine token costs. 
    - `run.json` is used to determine wall clock time, exit code etc. 
4. The run record is saved into the run store. 






