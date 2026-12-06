/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Session Id: session_01LCLeLhW7p3Zf3iMZbeL7t9
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

import { hasOverrides, showOverrides } from "../../domain/config/overrides.ts";
import { paintStatus } from "../../domain/format.ts";
import type { ExecutionRecord } from "../../services/RunDataStore/RunDataStore.ts";
import { type Paint, padEnd, plain } from "../../utils/colour.ts";
import { minute, plural } from "../../utils/format.ts";

/**
 * One line per execution, in the order given: its ID, test case, when it started, its matrix and
 * its status, in aligned columns, then the overrides it was run with, if any.
 */
export function renderExecutions(executions: ExecutionRecord[], paint: Paint = plain): string {
  const testCaseWidth = Math.max(...executions.map(({ testCase }) => testCase.length));
  const matrices = executions.map(
    ({ matrix }) => `${plural(matrix.permutations, "permutation")} × ${plural(matrix.iterations, "iteration")}`,
  );
  const width = Math.max(...matrices.map((matrix) => matrix.length));
  const statusWidth = Math.max(...executions.map(({ status }) => status.length));
  return executions
    .map((execution, i) => {
      const line = `${paint.bold(execution.executionId)}  ${padEnd(paint.magenta(execution.testCase), testCaseWidth)}  ${paint.dim(minute(execution.startedAt))}  ${matrices[i]!.padEnd(width)}  `;
      const status = paintStatus(execution.status, paint);
      if (!hasOverrides(execution.overrides)) return line + status;
      return `${line}${padEnd(status, statusWidth)}  ${paint.yellow(`overrides: ${showOverrides(execution.overrides)}`)}`;
    })
    .join("\n");
}
