# runNext

What `thunderjar run` runs. See `project-md/human-safe-space/refactor-work/architecture-plan.md`.

## How services reach it

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 500, "padding": 20}}}%%
flowchart TD
  index["src/cli/index.ts: builds every service"] -->|"Services"| program["createProgram(services)"]
  program --> cmd["createRunCommand(services)"]
  cmd -->|"on action"| deps["dependencies(services): renames, picks: no new services"]
  deps -->|"Dependencies"| L1["runCommand(name, options, deps)"]
  L1 -->|"resolveTestCase, preflight"| L2["runTestCase(config, deps, mode)"]
  L2 -->|"plan, inspect images (--build-only: scheduleLoop with no container runs)"| L3["runManifest(manifest, config, deps)"]
  L3 -->|"scheduleLoop: builds, starts, pushes, measures"| run["startContainerRun(run, context, deps, progress)"]
```

`dependencies()` only maps one shape onto the other:

| `Services` (src/cli/services.ts) | `Dependencies` (types.ts) |
| --- | --- |
| `runSettings` | `settings` |
| `runDataStore` | `runStore` |
| `runDataStoreLocation` | `runStoreLocation` |
| `io.stdout`, `io.stderr` | `stdout`, `stderr` |
| everything else | same name |

Never build a service here or in the command: add it to `Services` and build it in `src/cli/index.ts`.

## Where each thing lives

- `runCommand/`
  - Level 1. Splits the options, resolves the test case, checks what must hold before anything is built, drives the displayer, and listens for Ctrl+C while it runs.
- `runTestCase/`
  - Level 2. Plans, then runs, stopping early for `--dry-run`. `--build-only` runs the schedule loop with only images in it. Runs the runtime's hooks around it.
- `plan/`
  - Pure. Lays a resolved config out as a `Manifest`.
- `ensureImages/`
  - `createImagePreparer`: pulls or builds a pre-run image the runtime lacks, when the scheduler's `buildImage` asks.
- `runManifest/`
  - Level 3. Records the execution, and has the scheduler build, run, push and measure.
- `scheduleLoop/`
  - Runs the scheduler: the config's `scheduler`, or else `pipelinedScheduler` (src/api/scheduler.ts) with the run's concurrency, cache warm-up and upload backlog cap. Calls its `schedule(state, actions)` and carries out the actions. Four lists: pre-run images and container runs (planned), then post-run images and measurement runs (listed as container runs produce them). A container run starts once its own image is ready.
- `runPermutation/`
  - `startContainerRun`: agent, commit, record, and it hands back the measuring for the scheduler to start. `runPermutation`: the same, then upload and measure straight away. Neither throws.
- `uploadQueue/`
  - `pushPostrunImage`: pushes one post-run image, which the scheduler starts. The queue, with its own concurrency, is what `runPermutation` uses.
- `hooks/`, `timed/`
  - The runtime's hooks, once each per execution; phase timings into the state.

## Ctrl+C

`deps.interrupts` (src/services/Interrupts/) gives one abort signal, `forceQuit`: Ctrl+C, or SIGTERM, quits at once. Each level reacts to it itself.

| Where the run is | Ctrl+C, or SIGTERM |
| --- | --- |
| Image not yet built or pulled | `skipped` |
| Waiting for a slot | Never starts: `abandoned` |
| Agent running, not yet committed | Container removed: `abandoned`, no commit, no image |
| Committed, measuring | Measurement containers killed, result lost |
| Committed, in the upload queue | Push cancelled |

There is no graceful wind down: the terminal sends Ctrl+C to the `docker` children too, as they share thunderjar's process group, so they'd stop anyway.

- `runCommand` calls `interrupts.listen()`, and its stop function in `finally`.
  - Not `main`: a SIGINT listener replaces the default exit, so every other command would stop exiting on Ctrl+C.
- An interrupted `run` exits 130, or 143 for SIGTERM.

Lower levels never print. They write to the run state, and the displayer draws it with `renderRun` (src/services/Displayer/renderRun/renderRun.ts), or prints it as JSON with `--json`.

## Where it differs from the architecture plan

- `TestCaseConfig` carries everything read from the project.
  - Each permutation hashed, with its harness's functions, and the task's measurements.
  - So `plan` is pure, and nothing below level 1 reads the project, except to build an image.
- `createImagePreparer` and `runManifest` take the config as well as the manifest.
  - The manifest is data only, so `--dry-run --json` can print it. The Dockerfiles and functions stay in the config.
- `runPermutation` takes a `RunContext`: the manifest and the config.
- `PlannedParameter` has no `apply` source: parameters aren't loaded that way yet.
- `Dependencies` has no `logger`: modules take one with `moduleLogger`, as the rest of `src/` does.
- The settings are `RunSettings`, not on `Env`.

## Settings from the environment

| Variable | What | Default |
| --- | --- | --- |
| `THUNDERJAR_CONCURRENCY` | Containers at once. `--concurrency` wins over it; it wins over the runtime's. | the runtime's, or 1 |
| `THUNDERJAR_UPLOAD_BACKLOG_CAP` | New runs wait while more images than this wait to upload. | 4 |
| `THUNDERJAR_UPLOAD_CONCURRENCY` | Post-run images pushed at once. | 2 |
| `THUNDERJAR_CACHE_WARMUP_MS` | How long a permutation's first run has before its others start. The test harness sets 0. | 5000 |
