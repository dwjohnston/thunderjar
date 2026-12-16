---
name: tj-config
description: Edit a project's `.thunderjar/thunderjar.config.ts`, i.e. where images are pushed, where run data lives (a local SQLite file or a shared Postgres database), the secrets or SSH agent that prerun builds get, and where containers run. Use when the user wants to push images to a registry, keep them local, let a code state clone a private repository, or run containers on a remote or cloud Docker host.
---

# Edit `thunderjar.config.ts`

The config has five fields.

```ts
import { declareConfig, sqliteStore } from "thunderjar";

export default declareConfig({
  project: "widgets",
  imageStore: null,
  runDataStore: sqliteStore({ path: "./.thunderjar/.data/runs.sqlite" }),
  build: { secrets: [{ id: "github", env: "GITHUB_TOKEN" }], ssh: true },
  runtime: { command: ["docker", "--context", "cloud"] },
});
```

| Field | What it is | Required |
|---|---|---|
| `project` | The name this project's runs are recorded under | Yes |
| `imageStore` | The registry repository prerun and postrun images are pushed to, or `null` | Yes |
| `runDataStore` | Where run results are recorded: `sqliteStore` or `postgresStore` | Yes |
| `build` | Secrets and the SSH agent for prerun builds, and how many build at once | No |
| `runtime` | Where `run` runs containers, instead of the local Docker daemon | No |

## `project`

The name every command records and reads runs under: lower-case letters, digits, `-` and `_`. `init` names it after the project's folder.

```ts
project: "widgets",
```

- Every command reads and writes only this project's runs. Projects that share a run data store never see each other's runs, even with tasks of the same name.
- So several repositories can share one Postgres schema, set up once.
- Outside any project, `--data-dir` reads every project's runs in the file, and can't write.
- `thunderjar view` shows every project in the store when `THUNDERJAR_VIEW_ALL_PROJECTS=1` is set, with a project selector at the top of the page.
  - The config's project is shown first. Picking another puts it in the URL, e.g. `http://localhost:4300/?project=gadgets#/`, so links keep it.
  - Unset, or any other value, the page shows only the config's project, as before.

  ```sh
  THUNDERJAR_VIEW_ALL_PROJECTS=1 thunderjar view
  ```

✅ **Do** give each project its own name.

❌ **Don't** rename a project that has runs recorded.

**Why:** its runs stay under the old name, and the project no longer sees them. `db migrate --rename-project old=new` moves them.

## `imageStore`

`null` keeps images in the local Docker daemon. Nothing is pushed, and no login is needed.

To push, name a repository, without a tag:

```ts
imageStore: { repository: "ghcr.io/acme/thunderjar-images" },
```

Then the user runs `docker login ghcr.io`. A repository with no host, e.g. `acme/images`, is on `docker.io`.

**Why:** `build` and `run` check the login before building anything, so a missing login fails in seconds instead of after the agents have run.

## `runDataStore`

Where run results are recorded. Two stores exist.

| Store | For | Shared |
|---|---|---|
| `sqliteStore({ path })` | One machine. `init` scaffolds this | No |
| `postgresStore({ urlEnv })` | CI and developers seeing the same runs | Yes |

### `sqliteStore`

```ts
runDataStore: sqliteStore({ path: "./.thunderjar/.data/runs.sqlite" }),
```

- `path` is relative to the project folder, the one holding `.thunderjar/`, unless it's absolute.
- The file and its folder are created on the first `run`.
- A file written by a thunderjar before the relational tables is deleted the first time a command uses it, which prints one line saying so. Its runs aren't copied: local stores start clean.

✅ **Do** keep the file out of git. `init` gitignores `.thunderjar/.data/`.

❌ **Don't** put the file on a network share to share it.

**Why:** it's a binary file every `run` rewrites, so commits conflict, and SQLite's locking isn't reliable over NFS or SMB.

### `postgresStore`

```ts
import { declareConfig, postgresStore } from "thunderjar";

runDataStore: postgresStore({ urlEnv: "THUNDERJAR_DB_URL" }),
// or, with its own schema and admin URL variable:
runDataStore: postgresStore({ urlEnv: "THUNDERJAR_DB_URL", schema: "evals", adminUrlEnv: "EVALS_ADMIN_URL" }),
```

- `urlEnv` names the variable holding the connection URL, e.g. `postgres://user:pass@host:5432/postgres`.
  - That URL needs only SELECT, INSERT and UPDATE on the tables.
- The tables are in `schema`, by default `thunderjar`, with `thunderjar_migrations`, which records the schema's version. The database can hold other schemas and tables.
  - Run data is in the relational tables, one per kind of thing, e.g. `thunderjar_executions_v2`, `thunderjar_container_runs_v2`, `thunderjar_turns` and `thunderjar_measures`, and summaries in `thunderjar_execution_summaries`.
  - Scores are in `thunderjar_metric_values`, under the hashes of the metrics in `thunderjar_metric_definitions` and the measurements in `thunderjar_measurement_definitions`. `run` writes its own runs' scores; `thunderjar rescore <task>` writes every run's.
  - `thunderjar_executions` and `thunderjar_container_runs`, one JSON record per row, are read-only since migration 4, which copied their records into the relational tables. An older thunderjar can still read them, but can't write.
- `thunderjar db migrate` creates the schema and the tables, or brings them up to date, with the URL in `adminUrlEnv`, by default `THUNDERJAR_DB_URL_ADMIN`. Running it again is harmless. `db setup` is another name for it.
  - Other commands never create or change them. If they're missing or out of date, they and `doctor` stop, saying to run `db migrate`.
  - After upgrading thunderjar, run `db migrate` again.
  - It migrates every project's runs in the schema, from any one of them. It needs no other project's config.
  - A store migrated by a newer thunderjar is refused, by every command and by `db migrate`, until the project upgrades thunderjar. So once one project sharing the schema upgrades and migrates, the others stop until they upgrade too.
- Runs recorded before projects (migration 6) belong to the project `default`. Give them to a project once:

  ```sh
  thunderjar db migrate --rename-project default=widgets
  ```

  - It refuses if `widgets` has executions already, and changes nothing.
  - A SQLite file needs none of this: it's one project's, so its `default` runs become the project's as it's migrated.
- Errors name the store as `Postgres at $THUNDERJAR_DB_URL`, never by its URL.

✅ **Do** have the user run `thunderjar db migrate` with an admin URL, e.g. the database owner's, before the first `run` and after each upgrade.

❌ **Don't** set the admin URL on machines that only run experiments, e.g. CI.

**Why:** the admin URL may drop tables. Only setting up needs it.

✅ **Do** have the user export the variable in the shell, or CI secret store, that runs `thunderjar`. Commands that use the store stop if it's unset.

❌ **Don't** write the URL into the config.

**Why:** the URL holds the database password, and the config is committed.

#### Viewing it from Supabase, with `view --supabase`

`thunderjar view --supabase` serves only the page. The browser reads the runs from Supabase's Data API, as the anon role, out of read-only views in the `<schema>_viewer` schema, e.g. `thunderjar_viewer`, which `db migrate` creates.

- The page shows only the config's project's runs, unless `THUNDERJAR_VIEW_ALL_PROJECTS=1` is set, when it shows every project's, with a selector. Either way the anon role can read every project's rows in the views, so anyone with the page can query them all.

- It needs `SUPABASE_URL` and `SUPABASE_ANON_KEY`, the project's URL and anon (publishable) key.
- The views are the relational tables', e.g. `executions`, `container_runs`, `turns` and `measures`, so the page is put together from rows. A page built before migration 4 reads views that no longer exist: deploy the page again after `db migrate`.
- An execution's page works out its metrics from the views of the store's metric values and definitions, as `thunderjar view` does, so it needs no project code. Runs that were never scored, e.g. backfilled ones, show none until `thunderjar rescore <task>` is run from a checkout.
- Migration 5 adds the views of tasks, harnesses, metric groups and metric values. A page built before it can't show metrics: deploy the page again after `db migrate`.
- Nobody can read the views until the user grants them, by hand, once:

  ```sql
  GRANT USAGE ON SCHEMA thunderjar_viewer TO anon;
  GRANT SELECT ON ALL TABLES IN SCHEMA thunderjar_viewer TO anon;
  ```

  Then add `thunderjar_viewer` to *Project Settings → Data API → Exposed schemas*.
- A `db migrate` that rebuilds or adds views, e.g. migrations 4 and 5, grants the new ones to every role that could read the old ones, so the grant needn't be run again.

✅ **Do** leave the grant to the user, and tell them what it exposes.

❌ **Don't** put the grant in a migration.

**Why:** the anon key ships in the page, so anyone with the page can read every execution and container run, including prompts, replies and stderr.

### `--data-dir`

`run`, `executions`, `show` and `view` take `--data-dir <dir>` to use the SQLite file `<dir>/runs.sqlite` for one command, whichever store the config names.

## `build`

For a code state or other fragment that needs a credential only while its image builds, e.g. to clone a private repository.

- `secrets`: each `{ id, env }` is passed as `docker build --secret id=<id>,env=<env>`.
  - The fragment mounts it for one `RUN`, at `/run/secrets/<id>`.
- `ssh: true`: passes the host's SSH agent as `docker build --ssh default`, for `git clone git@github.com:…`.

e.g. the config:

```ts
build: { secrets: [{ id: "github", env: "GITHUB_TOKEN" }] },
```

and the fragment's Dockerfile:

```dockerfile
RUN --mount=type=secret,id=github git clone \
  "https://x-access-token:$(cat /run/secrets/github)@github.com/acme/private.git" /workspace
```

✅ **Do** have the user export the variable in the shell that runs `thunderjar`. `plan`, `build` and `run` stop if it's unset or empty.

❌ **Don't** write the secret's value into the config, a fragment, or a build arg.

**Why:** Docker reads a secret from the environment as it builds. It never reaches an image layer, the run data or any hash, so changing a token doesn't rebuild every image.

### `concurrency`

How many prerun images `build` and `run` build at once. It defaults to 1, one after another.

```ts
build: { concurrency: 4 },
```

- With more than 1 here, or a runtime `concurrency` above 1, `run` starts each iteration as soon as its own prerun image is built and pushed, while the rest are still building.
- If a build fails after some iterations have started, those finish and are recorded, and the execution is recorded as failed.

✅ **Do** size it to the machine that builds: the runtime, if there is one, or else the machine that runs `thunderjar`.

**Why:** Each build uses that machine's CPU, memory and network. Too many at once take longer in total than fewer.

## `runtime`

For building images and running containers somewhere other than the local Docker daemon, e.g. a cloud VM. `command` is any command that takes the `docker` CLI's arguments. Thunderjar puts it in front of each Docker command `build` and `run` send.

```ts
runtime: { command: ["docker", "--context", "cloud"] },
// or ["docker", "-H", "ssh://me@build-host"], or ["podman", "--remote"]
```

- Prerun images are built on the runtime and pushed from there to the image store. The runtime pulls only those the store already had and it doesn't, then runs, measures and pushes postrun images there.

✅ **Do** set `imageStore` too. A `runtime` without one is a config error.

✅ **Do** have the user log the runtime in to the image store's registry, on the runtime's side.

❌ **Don't** set up the runtime's registry login from the config or a fragment.

**Why:** The runtime pulls from and pushes to the registry itself. Thunderjar never sends credentials to it, and each platform sets up registry access its own way.

### `concurrency`

How many containers run on the runtime at once. It defaults to 1, one after another.

```ts
runtime: { command: ["docker", "--context", "cloud"], concurrency: 4 },
```

- `thunderjar run --concurrency <n>` overrides it for one run, and is the only way to run several at once without a runtime.

✅ **Do** ask the user how much CPU and memory the runtime has, and size `concurrency` to it.

❌ **Don't** set it to the number of iterations just to finish sooner.

**Why:** Each container is an agent that also runs builds and tests. Too many at once starve each other, so timings and timeouts stop being comparable between runs.

## Check the change

```sh
thunderjar plan <test case>
```

`plan` loads the config and reports each wrong field by name.

With an `imageStore` or `runtime`, also run:

```sh
thunderjar doctor
```

`doctor` checks the local `docker login`. With a runtime, it pushes a tiny probe image and pulls it through the runtime, so a missing login fails now instead of during a run.
