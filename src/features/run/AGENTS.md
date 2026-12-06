# runNext

What `thunderjar run` runs. See `project-md/human-safe-space/refactor-work/architecture-plan.md`.

## How services reach it

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 500, "padding": 20}}}%%
flowchart TD
  index["src/main.ts: builds every service"] -->|"Services"| program["createProgram(services)"]
  program --> cmd["createRunCommand(services)"]
  cmd -->|"on action: the parsed options"| run["run(name, options, services): prints a known error, returns the exit code"]
  run --> deps["dependencies(services): renames, picks: no new services"]
  deps -->|"Dependencies"| L1["runCommand(name, options, deps)"]
  L1 -->|"resolveTestCase, preflight"| L2["runTestCase(config, deps, mode)"]
  L2 -->|"plan, ensureImages"| L3["runManifest(manifest, config, deps)"]
  L3 -->|"scheduler"| one["runPermutation(run, context, deps, uploads)"]
```

`dependencies()` only maps one shape onto the other:

| `Services` (src/cli/services.ts) | `Dependencies` (types.ts) |
| --- | --- |
| `runSettings` | `settings` |
| `runDataStore` | `runStore` |
| `runDataStoreLocation` | `runStoreLocation` |
| `io.stdout`, `io.stderr` | `stdout`, `stderr` |
| everything else | same name |

Never build a service here or in the command: add it to `Services` and build it in `src/main.ts`.

## Where each thing lives

- `run.ts`
  - What the command calls. Runs level 1, prints an error it knows (`runFailure/` words it), and returns the exit code. The command sets it.
- `runCommand/`
  - Level 1. Splits the options, resolves the test case, checks what must hold before anything is built, drives the displayer, and listens for Ctrl+C while it runs.
- `runTestCase/`
  - Level 2. Plans, then builds images, then runs, stopping early for `--dry-run` and `--build-only`. Runs the runtime's hooks around it.
- `plan/`
  - Pure. Lays a resolved config out as a `Manifest`.
- `ensureImages/`
  - Pulls or builds each pre-run image the runtime lacks.
- `runManifest/`
  - Level 3. Records the execution, schedules the runs, drains the uploads.
- `scheduler/`
  - One worker per concurrency slot, prompt-cache warm-up, upload backpressure.
- `runPermutation/`
  - One run: agent, commit, record, then upload and measure. Never throws.
- `uploadQueue/`
  - Pushes post-run images with its own concurrency.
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

Lower levels never print. They write to the run state, through `deps.state`'s methods, e.g. `state.patchRun(runId, { status: "running" })`, and the displayer draws it with `renderRun` (src/services/Displayer/renderRun/renderRun.ts), or prints it as JSON with `--json`.

## Tests

- `run.test.ts` runs the whole feature on a project in memory: `servicesFor()` in `testing/project.ts` gives every service as a fake.
- Each level's own tests start from a resolved config: `config()` and `fakes()` in `testing/fixtures.ts`.

## Where it differs from the architecture plan

- `TestCaseConfig` carries everything read from the project.
  - Each permutation hashed, with its harness's functions, and the task's measurements.
  - So `plan` is pure, and nothing below level 1 reads the project, except to build an image.
- `ensureImages` and `runManifest` take the config as well as the manifest.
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
