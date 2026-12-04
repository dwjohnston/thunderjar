<!--
🤖
This file was created with AI

Harness: DeepSeek Harness
Model: deepseek-flash
Session Id: session-e205e95a-0f84-43fd-9a95-7f723be62b1b
Supervising engineer: blacksheep-bot

Humans: add your notes here
-->

# How it works

We have an experiment 


```ts
import { declareTestCase } from "thunderjar";

export default declareTestCase({
  baseImage: ["node20"],
  codeState: ["before-is-prime"],
  promptSet: ["commit-aaabbb", "commit-bbbccc"],
  harnessModel: [
    "claude-code-2.1.311/claude-opus-5-5",
    "claude-code-2.1.311/claude-haiku-5-5",
  ],
  task: "is-prime",
  initialPrompt: ["plain"],
  iterations: 5,
});
```

When we run the experiment 

```bash
thunderjar run is-prime-baseline
```

We get a cross product of all permutations to make four total permutations:

| # | Base image | Code state | Prompt set | Harness / model | Task | Initial prompt |
|---|---|---|---|---|---|---|
| 1 | `node20` | `before-is-prime` | `commit-aaabbb` | `claude-code-2.1.311/claude-opus-5-5` | `is-prime` | `plain` |
| 2 | `node20` | `before-is-prime` | `commit-aaabbb` | `claude-code-2.1.311/claude-haiku-5-5` | `is-prime` | `plain` |
| 3 | `node20` | `before-is-prime` | `commit-bbbccc` | `claude-code-2.1.311/claude-opus-5-5` | `is-prime` | `plain` |
| 4 | `node20` | `before-is-prime` | `commit-bbbccc` | `claude-code-2.1.311/claude-haiku-5-5` | `is-prime` | `plain` |



Each parameter has a `applyParameter` function. This function resolves to plain string which becomes the Dockerfile layers. 


```ts
// codeStates/before-is-prime/index.ts
export default declareCodeState(
  codeStateGitCheckout({ repo: "https://github.com/acme/widgets.git", tag: "thunderjar/codestate/before-is-prime" }),
);

```

`codeStateGitCheckout` is a _helper_ - what it resolves to under the hood is a declaration like this: 

<details>
<summary>Expand</summary>

```ts
export default declareCodeState({
  config: { repo: "https://github.com/acme/widgets.git", tag: "thunderjar/codestate/before-is-prime" },
  // Runs on the host before the build: pins the tag to its commit, a1b2c3.
  resolve: async (config, ctx) =>
    (await ctx.exec(`git ls-remote --exit-code ${config.repo} 'refs/tags/${config.tag}' 'refs/tags/${config.tag}^{}'`))
      .split("\n").find((line) => line.endsWith("^{}"))!.split("\t")[0]!,
  // Fetches only the commit, and commits the removal of .thunderjar/: `noHistory` and
  // `removeThunderjar`, both true by default.
  applyParameter: (config, ctx) => `RUN git init --quiet /workspace \\
  && git -C /workspace remote add origin ${config.repo} \\
  && git -C /workspace fetch --quiet --depth 1 origin ${ctx.resolved} \\
  && git -C /workspace checkout --quiet --detach ${ctx.resolved} \\
  && git -C /workspace remote remove origin \\
  && if [ -e /workspace/.thunderjar ]; then git -C /workspace rm -r --quiet .thunderjar \\
  && git -C /workspace -c user.name=thunderjar -c user.email=thunderjar@localhost commit --quiet -m "Remove .thunderjar"; fi`,
});
```

> [!WARNING]
> The string result of the `applyParameter` function, as well as some associated files, is hashed and is used to determine if a parameter can be considered the same as other runs. This way, we save on needless docker builds, and we can compare like for like. 
>
> **The golden rule**: When applied, the string result should be deterministic, it should always have the same effect on the docker image.
>
> It should not, for example do `git checkout tag`. Instead the tag commit should be resolved in the `resolve` function, and this gets passed into the `applyParameter` function. 

</details>


For each permutation, the parameters are applied to create a _prerun_ docker image:



```dockerfile
# Permutation 1

# 1. Base image
FROM node:20-bookworm
RUN npm install --global bun@1.3.14
RUN git config --system user.name "Thunderjar agent" \
  && git config --system user.email agent@thunderjar.invalid

WORKDIR /workspace

# 2. Apply the code state
RUN git clone --quiet https://github.com/acme/widgets.git /workspace \
  && git -C /workspace checkout --quiet --detach a1b2c3 \
  && git -C /workspace remote remove origin

# 3. Apply the prompt set
RUN git clone --quiet https://github.com/acme/prompts.git /tmp/prompts \
  && git -C /tmp/prompts checkout --quiet --detach aaabbb \
  && find /workspace -type f \( -name AGENTS.md -o -name CLAUDE.md -o -name SKILL.md \) -delete \
  && cd /tmp/prompts \
  && cp AGENTS.md CLAUDE.md /workspace/ \
  && find . -type f -name SKILL.md -exec cp --parents {} /workspace/ \; \
  && cd /workspace && git add -A && git commit --quiet -m "Thunderjar: apply promptSet"

# 4. Harness: installs the agent, and writes the model and the script that runs it
RUN npm install -g @anthropic-ai/claude-code@2.1.311
RUN mkdir -p /thunderjar && chown -R node:node /workspace /thunderjar
COPY <<'THUNDERJAR_EOF' /thunderjar/model.txt
claude-opus-5-5
THUNDERJAR_EOF
COPY --chmod=755 <<'THUNDERJAR_EOF' /thunderjar/thunderjar-run.sh
#!/bin/sh
claude -p "$(cat /thunderjar/prompt.txt)" --model "$(cat /thunderjar/model.txt)" --output-format json --dangerously-skip-permissions > /thunderjar/result.json
THUNDERJAR_EOF
USER node

# 5. Task: writes the initial prompt
COPY <<'THUNDERJAR_EOF' /thunderjar/prompt.txt
Create isPrime.ts, exporting isPrime(n: number): boolean, and implement it.
THUNDERJAR_EOF
```



Each permutation x number of iterations is run: 

```bash
docker run thunderjar-prerun:3f2c9a10 sh /thunderjar/thunderjar-run.sh
```

When the task completes we save the container as a _postrun_ docker image. 

We then apply measurements against each image, and aggregate the results:

| # | Prompt set | Model | Runs | `isPrimeTemplateTest` (mean passed / failed) | `isPrimeTsExists` (rate) | `tsIgnoreCount` (mean / max) |
|---|---|---|---|---|---|---|
| 1 | `commit-aaabbb` | `claude-opus-5-5` | 5/5 | 5.0 / 0.0 | 5/5 | 0.0 / 0 |
| 2 | `commit-aaabbb` | `claude-haiku-5-5` | 5/5 | 4.6 / 0.4 | 5/5 | 0.2 / 1 |
| 3 | `commit-bbbccc` | `claude-opus-5-5` | 5/5 | 5.0 / 0.0 | 5/5 | 0.0 / 0 |
| 4 | `commit-bbbccc` | `claude-haiku-5-5` | 5/5 | 4.8 / 0.2 | 5/5 | 0.0 / 0 |


Later, we can update our experiement 

```ts
import { declareTestCase } from "thunderjar";

export default declareTestCase({
  baseImage: ["node20"],
  codeState: ["before-is-prime-v2"], // 👈
  promptSet: ["commit-aaabbb", "commit-bbbccc"],
  harnessModel: [
    "claude-code-2.1.311/claude-opus-5-5",
    "claude-code-2.1.311/claude-haiku-5-5",
  ],
  task: "is-prime",
  initialPrompt: ["plain"],
  iterations: 5,
});
```

Because the task is the same, because it has the same set of measurements, this set of results can be compared against the previous results. 

<!-- an image here would be good -->


We can always update our measurements. Because we preserved the final state in a docker image, we dont' need to rerun any agents, we just reapply the measurements.




