/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

// A card that describes what the pointer, or the keyboard's focus, is on: the app's own tooltip,
// styled like the rest of it, in place of the browser's plain-text one.

import { type ReactNode, type SyntheticEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

type Box = { left: number; top: number; right: number; bottom: number; width: number; height: number };
type Size = { width: number; height: number };

/** How far the card stays from what it describes, and from the window's edges, in pixels. */
const GAP = 8;

/**
 * Where a card of `card`'s size goes, in the window's coordinates: centred below `anchor`, or
 * above it if there's no room below, and never past the window's edges.
 */
export function placeCard(anchor: Box, card: Size, window: Size): { left: number; top: number } {
  const centred = anchor.left + anchor.width / 2 - card.width / 2;
  const left = Math.max(GAP, Math.min(centred, window.width - card.width - GAP));
  const below = anchor.bottom + GAP;
  const top = below + card.height > window.height - GAP ? anchor.top - GAP - card.height : below;
  return { left, top };
}

/** The card, laid over the page beside `anchor`, hidden until it's been measured so it never jumps. */
function Card({ anchor, children }: { anchor: Box; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number }>();
  useLayoutEffect(() => {
    const card = ref.current;
    if (!card) return;
    setAt(placeCard(anchor, { width: card.offsetWidth, height: card.offsetHeight }, { width: innerWidth, height: innerHeight }));
  }, [anchor]);
  return createPortal(
    <div ref={ref} className="hover-card" role="tooltip" style={at ? { left: at.left, top: at.top } : { left: 0, top: 0, visibility: "hidden" }}>
      {children}
    </div>,
    document.body,
  );
}

/**
 * A hover card of `content` for an element: spread `props` on it, and render `card` anywhere.
 * Shown while the pointer is over it or it has the keyboard's focus; hidden when the page scrolls.
 */
export function useHoverCard(content: ReactNode | undefined) {
  const [anchor, setAnchor] = useState<Box>();
  useEffect(() => {
    if (!anchor) return;
    const hide = () => setAnchor(undefined);
    addEventListener("scroll", hide, { capture: true, passive: true });
    return () => removeEventListener("scroll", hide, { capture: true });
  }, [anchor]);
  if (content === undefined) return { props: {}, card: null };
  const show = (e: SyntheticEvent<HTMLElement>) => setAnchor(e.currentTarget.getBoundingClientRect());
  const hide = () => setAnchor(undefined);
  return {
    props: { tabIndex: 0, onMouseEnter: show, onMouseLeave: hide, onFocus: show, onBlur: hide },
    card: anchor ? <Card anchor={anchor}>{content}</Card> : null,
  };
}
