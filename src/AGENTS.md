@HUMANS.md

# Layers

Each folder of `src/` is a layer. `bun run lint` fails on an import a layer may not make: see [scripts/layers/README.md](../scripts/layers/README.md).

| Layer | Holds | Must not |
| --- | --- | --- |
| `main.ts` | The composition root: builds the services, starts commander | |
| `cli/` | One commander definition per command: parses arguments, calls a feature | Do the work itself |
| `features/` | One folder per use case, e.g. `run`, `remeasure`, `purge` | Import another feature; print or exit except through `deps` |
| `domain/` | Logic and core types: plan, hashing, scoring, aggregation, config loading and validation | Do IO except through a service it is passed |
| `services/` | The outside world, rendering included, each with a fake | Import any other layer, types included |
| `export/` | The published package: `declareX` and the helpers parameter files use | Import `cli` or `features` |
| `instruments/` | Measurement plugins, given a measurement context | Import `cli` or `features` |
| `measureTesting/` | The second published entry point, `thunderjar/testing` | |
| `utils/` | Generic pure helpers with no domain words | Do IO |
| `testing/` | Test support | Be imported by non-test code |

## A command, end to end

- `src/cli/commands/<name>/<name>.ts`
  - The commander definition. Its action calls one feature function and hands the exit code on.
  - e.g.
    ```ts
    .action(reportingConfigErrors(services, async (task: string, options: Options) => {
      services.io.setExitCode(await rescore(task, options, services));
    }))
    ```
- `src/features/<name>/<name>.ts`
  - The work. `deps` is the last parameter, typed as the slice of `Services` it uses. It prints through `deps.displayer` and returns the exit code.
  - e.g.
    ```ts
    export async function rescore(task: string, options: { json?: boolean }, deps: Pick<Services, "fs" | "moduleLoader" | "runDataStore" | "displayer" | "clock" | "env">): Promise<number>
    ```
- `src/features/<name>/<name>.test.ts`
  - Calls the feature with fakes, and a project declared in memory with `fakeProject`.

What two features share goes to `domain/`. If it needs IO, it takes the service as a parameter.
