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


## Skills

Thunderjar comes with skills that teach your coding agent to set up experiments. Install them with [skills](https://github.com/vercel-labs/skills):

```bash
npx skills add dwjohnston/thunderjar \
  --skill tj-general \
  --skill tj-config \
  --skill tj-test-case \
  --skill tj-base-image \
  --skill tj-codestate \
  --skill tj-promptset \
  --skill tj-harness-model \
  --skill tj-measurements
```

| Skill | Use it to |
| --- | --- |
| tj-general | Understand how an experiment's image is built |
| tj-config | Set where images are pushed, where run data lives and where containers run |
| tj-test-case | Create a test case |
| tj-base-image | Add a base image |
| tj-codestate | Add a code state, the code an agent starts in |
| tj-promptset | Add a promptset, the instructions put over the code state |
| tj-harness-model | Add a harness, or the models it runs with |
| tj-measurements | Add or change how a task is scored |
