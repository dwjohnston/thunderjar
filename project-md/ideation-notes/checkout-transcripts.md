# Checkout: code, and transcripts

## What `checkout` treats as the code

`checkout` doesn't pick a code directory. It runs in the postrun image's working directory, the `WORKDIR` the agent ran in, and then:

- If the working directory is in a git repository, it moves to the top of it, `git rev-parse --show-toplevel`, and takes the whole repository.
- If it isn't, it runs `git init` there, so the working directory becomes the root.
- It runs `git add --all`, commits what the agent left uncommitted, and bundles `HEAD` onto `thunderjar/run/<test case>/<execution>/<run>`.

So the code is the git tree that contains the run's working directory. Anything outside that tree is left out, including `/thunderjar` (the prompt, result, stderr and run script) and the harness's home directory. Files that `.gitignore` covers are left out too, because `git add --all` skips them.

`--shell` is the only way to see the rest of the image.

## Idea: `checkout --transcripts`

The `tj-meta-preserve-transcript` skill could become part of `checkout`:

```sh
thunderjar checkout <run id> --transcripts --transcripts-dir=/foo/bar
```

## Names for what a run leaves behind

| What it is | Name | Flag |
|---|---|---|
| The harness's whole config and data directories, e.g. `~/.claude`, `~/.copilot`, `~/.codex`, `~/.local/share/opencode` | **harness home** | `--harness-home` |
| The session logs the harness wrote, e.g. `~/.claude/projects/*/<session>.jsonl`, or for OpenCode, which keeps sessions in a database, the output of `opencode export` | **transcripts** | `--transcripts` |
| `/thunderjar/*` (the prompt, result, stderr and run script) plus thunderjar's own record of the run | **run files** | `--run-files` |

- **Harness home** names the place, not what's in it, since it's a mix of configs, caches and sessions.
- **Transcripts** keeps the narrow meaning the code already uses, as in `readTranscript`.
- **Run files** come from thunderjar, not the harness. They aren't called artifacts, because task files use "Artifacts" for what a task delivers.

Together with the code branch, these make up the run's **end state**, the term `checkout` already uses for the code. `--all` would take everything.

Each harness declaration, rather than the CLI, should say where its transcripts and home are, since harnesses already read transcripts for `collectToolCalls`.

Still to decide:

- Whether these flags come with the branch or replace it.
- Whether it takes a whole execution as well as one run.
- The folder layout, and whether one `--dir` serves all three.
