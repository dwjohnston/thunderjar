@HUMANS.md

## A project in memory: `fakeProject`

[`fakeProject.ts`](./fakeProject.ts) builds a `.thunderjar/` project out of declarations, for tests of code that loads one. It returns a `FakeFs` and a `FakeModuleLoader`, so it can be passed as `deps`.

```ts
const project = fakeProject({ ...smallProject(), testCases: { mine: declareTestCase({ ... }) } });
const testCase = await loadTestCase(project, instruments, project.root, "mine");
```

- `smallProject()` is a valid project with one of each parameter. Spread it, then replace a part.
- `modules` sets a file's whole exports, or the error loading it rejects with. `files` adds other files, e.g. a prompt set's `files/AGENTS.md`.
- See [`fakeProject.humans.test.ts`](./fakeProject.humans.test.ts).
