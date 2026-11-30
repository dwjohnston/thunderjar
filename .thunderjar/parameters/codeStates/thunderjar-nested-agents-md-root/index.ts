/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Session Id: 448ba30c-26e3-4f56-9055-ef4ad6a74594
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

import { declareCodeState } from "thunderjar";

// This repository at the commit that added src/gauntlet/nested-agents-md, with the agent starting in
// the fixture's root, src/gauntlet/nested-agents-md, where only the root AGENTS.md is beside the agent.
//
// The commit is the one before the gauntlet-nested-agents-md task and test case were added, so the
// agent can't read their measurements. resolve looks up the tag's commit, so the Dockerfile
// pins a SHA.
export default declareCodeState({
  config: {
    repo: "https://github.com/dwjohnston/thunderjar.git",
    tag: "tj-thunderjar-nested-agents-md-root",
  },
  resolve: async (config, ctx) => {
    const tag = `refs/tags/${config.tag}`;
    const lines = (await ctx.exec(`git ls-remote --exit-code ${config.repo} ${tag} '${tag}^{}'`)).split("\n");
    // An annotated tag lists its own object, then the commit it points to, with ^{}.
    const line = lines.find((l) => l.endsWith("^{}")) ?? lines[0]!;
    return line.split("\t")[0]!;
  },
  applyParameter: (config, ctx) => `RUN git clone --quiet ${config.repo} /workspace \\
  && git -C /workspace fetch --quiet origin ${ctx.resolved} \\
  && git -C /workspace checkout --quiet --detach ${ctx.resolved} \\
  && git -C /workspace remote remove origin
WORKDIR /workspace/src/gauntlet/nested-agents-md`,
});
