/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Session Id: d78642e2-c858-51db-bb5e-8914c72c1bfe
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

import { declareCodeState } from "thunderjar";

// thunderjar-nested-hooks-root, with the fixture root's 🔴 hooks moved to the home directory of the
// image's `node` user, who runs the agent: ~/.claude/settings.json for Claude Code, and
// ~/.copilot/hooks/hooks.json for Copilot. a/ and b/ keep theirs. The agent starts in the fixture's root.
//
// Same tag as thunderjar-nested-hooks-root. resolve looks up the tag's commit, so the Dockerfile pins a SHA.
export default declareCodeState({
  config: {
    repo: "https://github.com/dwjohnston/thunderjar.git",
    tag: "tj-thunderjar-nested-hooks-root",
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
RUN fixture=/workspace/src/gauntlet/nested-hooks \\
  && mkdir -p /home/node/.claude /home/node/.copilot/hooks \\
  && mv $fixture/.claude/settings.json /home/node/.claude/settings.json \\
  && mv $fixture/.github/hooks/hooks.json /home/node/.copilot/hooks/hooks.json \\
  && git -C /workspace commit --quiet -am "Move the nested-hooks root hooks to the home directory" \\
  && chown -R node:node /home/node/.claude /home/node/.copilot
WORKDIR /workspace/src/gauntlet/nested-hooks`,
});
