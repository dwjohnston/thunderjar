/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Session Id: session_01LCLeLkDRJxkmE3KTtKDeyE
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

import { test } from "bun:test";
import { CHECKS, TIMEOUT, check } from "./transferChecks.support.ts";

// All five in one process: they only all pass if none leaves a lock held.
for (const name of CHECKS) test(name, () => check(name), TIMEOUT);
