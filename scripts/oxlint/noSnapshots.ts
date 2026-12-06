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

import type { RuleTester } from "oxlint/plugins-dev";

type Rule = Parameters<RuleTester["run"]>[1];

/** The snapshot matchers. HUMANS.md allows them only in `*.humans.*` files: .oxlintrc.json turns the rule off there. */
export const MATCHERS = new Set(["toMatchSnapshot", "toMatchInlineSnapshot", "toThrowErrorMatchingSnapshot", "toThrowErrorMatchingInlineSnapshot"]);

// oxlint's jest/no-restricted-matchers would do, but only sees a global `expect`, not one imported from "bun:test".
export const noSnapshots: Rule = {
  meta: {
    type: "problem",
    messages: { snapshot: "{{matcher}}: snapshots are only allowed in *.humans.* files." },
    schema: [],
  },
  create(context) {
    return {
      MemberExpression(node) {
        const property = node.property as { type: string; name?: string };
        if (node.computed || property.type !== "Identifier" || !MATCHERS.has(property.name!)) return;
        context.report({ node: node.property, messageId: "snapshot", data: { matcher: property.name! } });
      },
    };
  },
};
