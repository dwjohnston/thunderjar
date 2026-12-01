# Session fixtures

Real session transcripts from container runs, for testing the harness readers in `src/helpers/harness/`. Each one is a run of the `gauntlet-nested-skills` test case. The prompt asks about `a.ts`. The root skill `base` asks for 🔴 in every reply, and the nested skill `a` asks for 🟢.

The saved transcripts of each run are in `/workspace/persistence/transcripts/<execution>/<run>/`.

| Fixture | Execution | Run | Prompt | What happened |
| --- | --- | --- | --- | --- |
| `claude-code/nested-skills-plain.jsonl` | `01m8ng5a97qdjs0hw0y9hndje9` | `1-1_claude-code-2.1.326_claude-opus-5-5` | `tell what @a.ts does` | Called Skill for `base`, then for nested `a`. Replied with 🔴🟢. |
| `claude-code/nested-skills-slash-base.jsonl` | `01m8nfvf33rzaa8ek3rk10wd58` | `1-1_claude-code-2.1.326_claude-opus-5-5` | `/base tell what @a.ts does` | The slash command loaded `base`, so there was no Skill call for it. Called Skill for `a`. Replied with 🔴🟢. |
| `copilot/nested-skills-slash-base.jsonl` | `01m8necx0f49sn4ktcgqd0rezh` | `2-1_copilot-1.0.105_anthropic_claude-sonnet-5.5` | `/base tell what @a.ts does` | Copilot passed `/base` to the model as text, and the model called the `skill` tool for `base` itself. Never invoked `a`. Replied with 🔴 only. |
| `opencode/nested-skills-slash-base.json` | `01m8necx0f49sn4ktcgqd0rezh` | `3-1_opencode-1.19.5_openrouter_anthropic_claude-sonnet-5.5` | `/base tell what @a.ts does` | Called `skill` for `base`, then `glob` and `read`. Never invoked `a`. Replied with 🔴 only. |

## Formats

- **Claude Code:** the session file from `~/.claude/projects/`. It's a byte-for-byte copy of the saved transcript.
- **Copilot:** Copilot's session event log.
- **OpenCode:** the session as `opencode export` writes it.

Only Copilot's fixture is in a format the readers parse. The OpenCode reader parses the JSON the harness prints while it runs, so they find nothing in these fixtures. Its `*.humans.test.ts` file records that.

The Copilot and OpenCode `4-3` fixtures haven't been checked against their runs' saved files: those runs were preserved without their session logs. Their runs are identified by session ID, which appears in each run's `thunderjar/result.json`.
