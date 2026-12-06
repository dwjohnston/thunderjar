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

// Claude Code's session transcript: one JSON object per line.

export type TranscriptEntry = { type?: string; version?: string; message?: { model?: string } };

/** The entries of a transcript's text. A line that isn't JSON, e.g. a partly written last one, is left out. */
export function parseTranscript(text: string): TranscriptEntry[] {
  const entries: TranscriptEntry[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      entries.push(JSON.parse(line));
    } catch {
      // A partly written last line.
    }
  }
  return entries;
}

/** The models that answered in the session, in order of first use. */
export function modelsOf(entries: TranscriptEntry[]): string[] {
  const models = entries
    .filter((entry) => entry.type === "assistant")
    .map((entry) => entry.message?.model)
    .filter((model): model is string => !!model && model !== "<synthetic>");
  return [...new Set(models)];
}

/** The harness version from the transcript, for when the environment doesn't have it. */
export function versionOf(entries: TranscriptEntry[]): string | null {
  return entries.findLast((entry) => entry.version)?.version ?? null;
}
