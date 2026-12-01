
# Fixture scenarios



Each scenario is a checked-in project that the CLI runs against, the way a user would run it. The general fixture rules are in the root `AGENTS.md`, under "Fixtures".

## Layout

```
fixtures/
  node_modules/thunderjar      link to the repo root, so scenarios resolve `thunderjar`
  01_unitialised/              projects before `init`
  02_regular/                  initialised projects that work
  04_unhappy/                  projects broken on purpose
  05_real_agents/              projects that run a real agent
  06_capture/                  codebases for `thunderjar capture`, in Docker
    <NNNN>_<what it is>/       a scenario, e.g. 0201_minimal_existing_setup
      project/                 the user's project: the CLI runs here
      tsconfig.json            optional: type-checks the scenario, see below
      *.test.ts                optional: the scenario's type tests
```

- A scenario's ID is its 4 digits. The first two are its group's number.
- A folder only counts as a scenario if it has a `project/`.
- Anything that isn't part of the user's project sits beside `project/`, not in it.
- `.tmp/` holds the copies that tests write to. It is git-ignored.




## Fixtures of note

- 0201 - This matches the the user will get, out of the box, after running `thunderjar init`. 
- 0202 - This is a workhorse fixture that we are using to test the configuration of harnesses, primarerly. 