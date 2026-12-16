/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

import { describe, expect, it } from "bun:test";
import { placeCard } from "./hoverCard.tsx";

const window = { width: 1000, height: 800 };
const box = (left: number, top: number, width: number, height: number) => ({ left, top, right: left + width, bottom: top + height, width, height });

describe(placeCard, () => {
  it("centres the card below what it describes", () => {
    expect(placeCard(box(400, 100, 20, 20), { width: 200, height: 100 }, window)).toEqual({ left: 310, top: 128 });
  });

  it("keeps the card off the window's left edge", () => {
    expect(placeCard(box(0, 100, 20, 20), { width: 200, height: 100 }, window).left).toBe(8);
  });

  it("keeps the card off the window's right edge", () => {
    expect(placeCard(box(980, 100, 20, 20), { width: 200, height: 100 }, window).left).toBe(792);
  });

  it("puts the card above when there's no room below", () => {
    expect(placeCard(box(400, 740, 20, 20), { width: 200, height: 100 }, window).top).toBe(632);
  });
});
