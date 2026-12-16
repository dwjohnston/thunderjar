/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

// Times as the viewer shows them: in the reader's own time zone, with its offset, so two readers
// in different places see the same instant written two ways.

/**
 * `iso` to the minute in `timeZone`, the browser's own by default, with its UTC offset, e.g.
 * `2026-11-30 05:47+11:00` in Melbourne, `2026-11-29 18:47+00:00` in London.
 */
export function localMinute(iso: string, timeZone?: string): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZoneName: "longOffset",
    })
      .formatToParts(new Date(iso))
      .map(({ type, value }) => [type, value]),
  );
  // `GMT+11:00`, `GMT-05:00`, or plain `GMT` for UTC itself.
  const offset = parts.timeZoneName === "GMT" ? "+00:00" : parts.timeZoneName!.replace("GMT", "");
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}${offset}`;
}
