<!--
🤖 This file was created with AI. Harness: Claude Code. Session Id: 8019cc0b-f637-43cc-b9b6-f72966f326ff.
Supervising engineer: David Johnston. Humans: add your notes here.
-->

# Idea: start runs as their images become ready

## Now

`runTestCase` waits for `ensureImages` to finish every image before `runManifest` starts the scheduler. So:

- The first container run waits for the slowest image.
- Each image is pushed to the image store before any run can start from it, even though the runtime already has it.
- One failed build throws out of `ensureImages`, and nothing runs, even for images that built.

```mermaid
flowchart LR
  plan --> ensure["ensureImages<br/>build → push, every image"]
  ensure -->|"all ready"| sched["Scheduler"]
  sched --> perm["runPermutation"]
```

Each image does go build → push on its own, but the scheduler sits behind all of them.

## Proposed

Each image becomes ready on its own, and the scheduler starts a permutation's runs as soon as its image is ready. Pushing the prerun image to the image store moves off the critical path.

```mermaid
flowchart TD
  plan["plan"] --> images["ensureImages<br/>one pipeline per image, up to buildConcurrency"]

  subgraph pipeline["Per image"]
    direction LR
    check{"In the runtime<br/>or the store?"} -->|"runtime"| ready
    check -->|"store"| pull["pull"] --> ready
    check -->|"neither"| build["build"] --> ready
    build -.->|"in the background"| push["push prerun image<br/>to the image store"]
  end

  images --> pipeline
  ready(["ready(imageHash)"]) --> sched
  build -->|"fails"| failed(["failed(imageHash)"])
  failed -->|"its runs: skipped"| sched

  sched["Scheduler<br/>workers take the next run<br/>whose image is ready"] --> perm["runPermutation"]
  perm --> uq["UploadQueue<br/>postrun images"]
  push -.-> drain["drain before exit<br/>with the postrun uploads"]
  uq --> drain
```

## What changes

- **`ensureImages` doesn't block.** It returns a readiness source the scheduler can wait on, e.g. `whenReady(imageHash): Promise<"ready" | "failed">`. `--build-only` still awaits all of them.
- **The scheduler picks the next ready run.** A worker takes the first run, in manifest order, whose image is ready and whose permutation isn't warming up. When none is ready, it waits for the next `ready`.
  - This also settles the **Open** caveat in the architecture plan: workers no longer sit idle behind one permutation's warm-up.
- **A failed image fails only its own runs.** They come back `skipped`, and the other permutations still run.
- **The prerun push runs in the background.** A container run starts from the local tag. The push joins the upload queue's drain, so the next execution, or another machine, can still pull it.
  - The containers start from `storedPrerunImage` today, which the push creates as a tag. They'd start from `prerunImage`, with the stored reference recorded on the run as now.
- **Build concurrency and run concurrency share the machine.** Runs starting during builds compete for CPU with them. A first cut can keep the two limits separate, as now.

## Open

- Does a run record the stored prerun reference before its push has finished? If the push then fails, the record points at an image the store never got.
- Should backpressure count prerun pushes as well as postrun uploads?
