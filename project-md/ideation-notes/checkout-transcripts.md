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

A transcript here means the session logs the harness itself wrote during the run, for example Claude Code's `~/.claude/projects/*/<session>.jsonl`, or for OpenCode, which keeps sessions in a database, the output of `opencode export`. It doesn't mean the harness's whole home directory or thunderjar's own `/thunderjar` files.

Each harness declaration, rather than the CLI, should say where its transcripts are, since harnesses already read them for `collectToolCalls`.

Still to decide:

- Whether `--transcripts` comes with the branch or replaces it.
- Whether it takes a whole execution as well as one run.
- The folder layout, and whether to also offer the harness's whole home directory.
