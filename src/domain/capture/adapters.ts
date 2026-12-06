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

// One adapter per harness, each turning the JSON its hook passes on stdin into a `CaptureEvent`.
//
// All three payloads are snake_case: Claude Code's natively, Copilot CLI's when its hooks are named
// in PascalCase, and OpenCode's because the plugin `capture install` writes builds it so.
import { HARNESSES, type HarnessId } from "./records.ts";
import type { Variables } from "./settings.ts";

export function isHarness(value: string): value is HarnessId {
  return (HARNESSES as readonly string[]).includes(value);
}

/** What capture needs from one hook call, whichever harness made it. */
export type CaptureEvent = {
  harness: HarnessId;
  sessionId: string;
  cwd: string;
  /** The prompt, on a prompt event. */
  prompt?: string;
  transcriptPath?: string;
  model?: string;
  permissionMode?: string;
  lastAssistantMessage?: string;
  turnId?: string;
  effort?: string;
  harnessVersion?: string;
  harnessSurface?: string;
};

type Payload = Record<string, unknown>;

export type Adapter = {
  /**
   * Whether this process is a hook of the adapter's harness. Copilot CLI also runs the hooks in
   * `.claude/settings*.json`, and without this would record its sessions twice, once as Claude Code.
   */
  runningUnder(variables: Variables): boolean;
  /** The event of a hook's payload. `cwd` is the folder the hook runs in, for a payload that names none. */
  toEvent(payload: Payload, variables: Variables, cwd: string): CaptureEvent;
  /** The command that prints the harness's version, for the start record. Null where the environment has it. */
  versionCommand: string[] | null;
};

const text = (value: unknown): string | undefined => (typeof value === "string" && value !== "" ? value : undefined);

/** The fields every harness's payload shares. */
function common(harness: HarnessId, payload: Payload, cwd: string): CaptureEvent {
  const sessionId = text(payload.session_id);
  if (!sessionId) throw new Error(`${harness} hook input has no session_id`);
  return {
    harness,
    sessionId,
    cwd: text(payload.cwd) ?? cwd,
    // A prompt may be empty: keep it, so a prompt event is still one.
    ...(typeof payload.prompt === "string" && { prompt: payload.prompt }),
    ...(text(payload.transcript_path) && { transcriptPath: text(payload.transcript_path) }),
    ...(text(payload.permission_mode) && { permissionMode: text(payload.permission_mode) }),
    ...(text(payload.last_assistant_message) && { lastAssistantMessage: text(payload.last_assistant_message) }),
  };
}

/** The version in what `<command> --version` prints, e.g. `1.0.105` from `GitHub Copilot CLI 1.0.105`, or null. */
export function parseCliVersion(output: string): string | null {
  return output.match(/\d+\.\d+\.\d+[\w.-]*/)?.[0] ?? null;
}

const omitUndefined = <T extends object>(value: T): T => Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;

export const ADAPTERS: Record<HarnessId, Adapter> = {
  "claude-code": {
    runningUnder: (variables) => variables.CLAUDECODE === "1",
    toEvent: (payload, variables, cwd) =>
      omitUndefined({
        ...common("claude-code", payload, cwd),
        // `AI_AGENT` looks like `claude-code_2-1-322_harness`. It isn't documented, so the transcript is the fallback.
        harnessVersion: variables.AI_AGENT?.match(/^claude-code_(\d+(?:-\d+)*)_/)?.[1]?.replaceAll("-", "."),
        harnessSurface: text(variables.CLAUDE_CODE_ENTRYPOINT),
        effort: text((payload.effort as { level?: unknown } | undefined)?.level) ?? text(variables.CLAUDE_EFFORT),
      }),
    versionCommand: null,
  },
  copilot: {
    runningUnder: () => true,
    // No model or last message. `transcriptPath` is kept, so its models can be read later.
    toEvent: (payload, _variables, cwd) => common("copilot", payload, cwd),
    versionCommand: ["copilot", "--version"],
  },
  opencode: {
    runningUnder: () => true,
    toEvent: (payload, _variables, cwd) => omitUndefined({ ...common("opencode", payload, cwd), model: text(payload.model) }),
    versionCommand: ["opencode", "--version"],
  },
};
