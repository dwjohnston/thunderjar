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

// thunderjar-nested-hooks-root, without a git repository: /workspace holds only src/gauntlet/nested-hooks,
// with no .git, and the agent starts in the fixture's root. Copilot reads .github/hooks/ at the git root; with no
// git root it reads the folder it starts in.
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
  applyParameter: (config, ctx) => `RUN git clone --quiet ${config.repo} /tmp/repo \\
  && git -C /tmp/repo fetch --quiet origin ${ctx.resolved} \\
  && git -C /tmp/repo checkout --quiet --detach ${ctx.resolved} \\
  && mkdir -p /workspace \\
  && cp -a /tmp/repo/src/gauntlet/nested-hooks/. /workspace/ \\
  && rm -rf /tmp/repo
WORKDIR /workspace`,
});
