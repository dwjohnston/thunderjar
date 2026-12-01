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

## What's in a harness home

From one preserved run per harness, in execution `01m8ne0k0prjw3558aeq2ktzgb`. The transcript is a small part of each.

**Claude Code** (`~/.claude`, 260K)

- Transcript: `projects/<cwd>/<session>.jsonl`.
- Other session files: `sessions/`, `session-env/`, `shell-snapshots/`.
- Config and policy: `remote-settings.json`, `policy-limits.json` and their signature and stamp files, `plugins/store/`, `backups/.claude.json.backup.*`.
- Memory: `projects/-workspace/memory/`, the agent's own memory folder, which may be worth keeping.

**Copilot** (`~/.copilot`, 460K)

- Transcript: `session-state/<session>/events.jsonl`.
- The rest of each session's folder: `checkpoints/`, `rewind-file-snapshots/`, `files/`, `research/`, `workspace.yaml`.
- Database: `session-store.db` with its `-wal` and `-shm` files. It probably holds the session index; not checked.
- Config and logs: `config.json`, `installed-plugins/`, `logs/process-*.log`, lock files.

**Codex** (`~/.codex`, 109M)

- Transcript: `sessions/YYYY/MM/DD/rollout-*.jsonl` (224K).
- SQLite databases: `state_5`, `logs_2`, `thread_history_1`, `memories_1`, `queue_1`, `goals_1`.
- Config and skills: `config.toml`, `installation_id`, `skills/.system/` (the built-in skills).
- Clutter: `.tmp/` is 105M of the 109M, a git clone of Codex's plugins repository, not run data.

**OpenCode** (`~/.local/share/opencode`, 556K)

- Transcript: inside `opencode.db`, so it has to be exported; there's no file to copy.
- Snapshots: `snapshot/<hash>/`, the git snapshots OpenCode takes of the workspace.
- Logs: `log/opencode.log`, plus `repos/`.

What the useful parts come to:

- Transcripts are worth having.
- Logs, such as Copilot's process log and `opencode.log`, help when the harness itself misbehaves, apart from what the agent did. They may deserve their own flag, `--harness-logs`.
- Harness-side snapshots of the workspace, such as Copilot's checkpoints and OpenCode's `snapshot/`, mostly repeat the code branch.
- Config and caches matter mostly for debugging how the harness was set up. They're also where credentials would be, so check them for secrets before sharing.

So the harness home is for debugging, and should stay a raw dump. If it is copied, leave out Codex's `.tmp/`, or every run copies about 100M.

Still to decide:

- Whether these flags come with the branch or replace it.
- Whether it takes a whole execution as well as one run.
- The folder layout, and whether one `--dir` serves all three.
