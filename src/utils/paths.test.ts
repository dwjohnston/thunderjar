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

import { describe, expect, test } from "bun:test";
import { displayPath, resolvePath } from "./paths.ts";

describe(resolvePath, () => {
  test("a relative path is resolved against the folder, without `.` or `..` segments", () => {
    expect(resolvePath("/home/sam", "notes/./today/../todo.txt")).toBe("/home/sam/notes/todo.txt");
    expect(resolvePath("/home/sam", "../alex")).toBe("/home/alex");
  });

  test("an absolute path is kept, without a trailing slash", () => {
    expect(resolvePath("/home/sam", "/tmp/shopping/")).toBe("/tmp/shopping");
  });
});

describe(displayPath, () => {
  test("a path inside the folder is shown relative to it, and any other as it is", () => {
    expect(displayPath("/home/sam", "/home/sam/notes/todo.txt")).toBe("notes/todo.txt");
    expect(displayPath("/home/sam", "/home/samantha/todo.txt")).toBe("/home/samantha/todo.txt");
  });
});
