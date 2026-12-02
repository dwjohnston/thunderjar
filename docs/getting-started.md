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


It also comes with three harnesses, in `.thunderjar/parameters/harnessModels/`:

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

