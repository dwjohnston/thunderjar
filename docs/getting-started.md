<!--
🤖
This file was created with AI

Harness: DeepSeek Harness
Model: deepseek-flash
Session Id: session-e205e95a-0f84-43fd-9a95-7f723be62b1b
Supervising engineer: blacksheep-bot

Humans: add your notes here
-->

# Getting started

```bash
npx thunderjar init
```


This will create and populate a `.thunderjar` folder. 

The folder comes preconfigured with an example test case. 


Three harnesses come configured:

| Folder | Harness | Key it needs |
|---|---|---|
| `claude-code-2.1.311` | Claude Code | `CLAUDE_CODE_OAUTH_TOKEN` or `ANTHROPIC_API_KEY` |
| `copilot-1.0.105` | GitHub Copilot CLI | `COPILOT_GITHUB_TOKEN` |
| `opencode-1.19.5` | OpenCode, on OpenCode Zen | `OPENCODE_API_KEY` |

## Skills

Thunderjar comes with skills that teach your coding agent to set up experiments. Install them with [skills](https://github.com/vercel-labs/skills):

```bash
npx skills add dwjohnston/thunderjar --skill \
  tj-general tj-config tj-test-case tj-base-image \
  tj-codestate tj-promptset tj-harness-model tj-measurements
```

## Captures

Thunderjar Captures allow you to record a task you've given an agent as a one shot prompt, and capture the exact commit the code base was at when the task started and ended. 

This gives you a good starting point to create test cases. 

Captures need the capture hooks of the harness you use. Install them in the repository:

```bash
npx thunderjar capture install --harness claude-code   # or copilot, opencode
```

Add `--user` to install them for every repository instead.

Then install the capture skills:

```bash
npx skills add dwjohnston/thunderjar --skill \
  tj-oneshot tj-quick-capture tj-create-from-capture
```

| Skill | Use it to |
| --- | --- |
| `/tj-oneshot` | Give a prompt to a fresh, captured agent in its own worktree. It opens a pull request if the agent changed code. |
| `/tj-quick-capture` | Record what just went wrong in the current session, e.g. `/tj-quick-capture "Agent did not invoke /x skill"` |
| tj-create-from-capture | Turn a capture into a test case that reproduces it |

`/tj-oneshot` and `/tj-quick-capture` only run when you type them.

See [Thunderjar capture](./thunderjar-capture/).
