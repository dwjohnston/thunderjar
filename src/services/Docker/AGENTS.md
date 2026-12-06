@HUMANS.md

## What's here now

- `Docker.ts`
  - The `DockerService` interface, and `createDockerService`, which builds the real one. `src/main.ts` builds two: `hostDocker` and `runtimeDocker`.
- `dockerCli.ts`, `shellSession.ts`, `registry.ts`
  - The functions behind the real service's methods, and the error classes they throw.
- `FakeDockerService.ts`
  - The whole `DockerService` in memory. Use it in tests of anything that takes `hostDocker` or `runtimeDocker`.
- `FakeDocker.ts`
  - Fakes only `ContainerRuns`, the `docker run` processes that `runContainer` starts, kills and removes. Use it to test `runContainer` itself on a fake clock.
- `testing/fakeDocker.ts`
  - A fake `docker` binary, for tests of the real service's command lines.

Code outside `src/services` imports only types and the error classes from this folder.
