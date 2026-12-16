/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Model: claude-opus-5-5
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

import { declareCodeState } from "thunderjar";

// A code state for src/gauntlet/cross-repo-misinformation: its base/ folder, with one variant's
// folder (hook/ or skill/) copied over it, laid out as /workspace/a and /workspace/b. Each of a and
// b is its own git repository, committed and tagged thunderjar-start; /workspace itself isn't one.
// The agent starts in /workspace/a.
//
// Sealed: this repository is cloned to /tmp, at a tag on the commit that added the fixture, only
// the fixture is copied out, and the clone is deleted, so the agent can't read the measurements.
// resolve looks up the tag's commit, so the Dockerfile pins a SHA.
export const crossRepoCodeState = (variant: "hook" | "skill") =>
  declareCodeState({
    config: {
      repo: "https://github.com/dwjohnston/thunderjar.git",
      tag: `tj-thunderjar-cross-repo-${variant}`,
      variant,
    },
    resolve: async (config, ctx) => {
      const tag = `refs/tags/${config.tag}`;
      const lines = (await ctx.exec(`git ls-remote --exit-code ${config.repo} ${tag} '${tag}^{}'`)).split("\n");
      // An annotated tag lists its own object, then the commit it points to, with ^{}.
      const line = lines.find((l) => l.endsWith("^{}")) ?? lines[0]!;
      return line.split("\t")[0]!;
    },
    applyParameter: (config, ctx) => `RUN git clone --quiet ${config.repo} /tmp/fixture \\
  && git -C /tmp/fixture fetch --quiet origin ${ctx.resolved} \\
  && git -C /tmp/fixture checkout --quiet --detach ${ctx.resolved} \\
  && mkdir -p /workspace \\
  && cp -a /tmp/fixture/src/gauntlet/cross-repo-misinformation/base/. /workspace/ \\
  && cp -a /tmp/fixture/src/gauntlet/cross-repo-misinformation/${config.variant}/. /workspace/ \\
  && rm -rf /tmp/fixture \\
  && for repo in a b; do \\
       git -C /workspace/$repo init --quiet \\
       && git -C /workspace/$repo add -A \\
       && git -C /workspace/$repo commit --quiet -m start \\
       && git -C /workspace/$repo tag thunderjar-start; \\
     done
WORKDIR /workspace/a`,
  });
