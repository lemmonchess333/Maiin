import { useCallback, useRef } from "react";
import { readJson, scopedKey, writeString } from "@/lib/localStore";

/** Heights by key, kept while the app stays open. */
const heights = new Map<string, number>();
/** Keys the phone was asked for and had nothing usable under, so a block
 *  that redraws often asks storage once. */
const asked = new Set<string>();

/** A height as it is kept on the phone: with the screen width and the
 *  root text size it was measured at, since neither holds at another. */
interface Kept {
  height: number;
  width: number;
  text: number;
}

function screenNow(): { width: number; text: number } {
  return {
    width: window.innerWidth,
    text: parseFloat(getComputedStyle(document.documentElement).fontSize) || 16,
  };
}

function isKept(value: unknown): value is Kept {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.height === "number" &&
    v.height > 0 &&
    typeof v.width === "number" &&
    typeof v.text === "number"
  );
}

/**
 * The height a block had the last time it was drawn, for the placeholder
 * that holds its place the next time.
 *
 * A page that reads its data again each time it opens shows a placeholder
 * on every return to it, and a placeholder of a guessed height moves
 * everything under it when the block lands: Home's session card is much
 * shorter on a rest day than on a session day, and the food card jumped
 * on every return to Home. With the last height the placeholder is the
 * size of what replaces it. The first time a key is drawn there is
 * nothing remembered, and the caller's own guess stands.
 *
 * Put what the height depends on in the key, and keep the set of keys
 * small: a weekday, not a date. Give `measure` to the block as its `ref`,
 * and `height` to its placeholder. A null key remembers nothing.
 *
 * Take the two apart where the hook is called:
 * `const { measure, height } = useRememberedHeight(key)`. The React lint
 * rule reads an object with a field handed to `ref` as a ref itself, and
 * then refuses its `height` during render.
 *
 * With `keepFor` (the account's uid) the height is also kept on the phone,
 * so the first visit after the app is opened holds the right place too.
 * It is kept per account, and only read back at the screen width and text
 * size it was measured at.
 */
export function useRememberedHeight(
  key: string | null,
  options: { keepFor?: string | null } = {}
): {
  measure: (element: HTMLElement | null) => void;
  height: number | null;
} {
  const uid = options.keepFor ?? null;
  const name = key === null ? null : uid ? `${uid}:${key}` : key;
  /** Where the account's height is kept on the phone. */
  const uidKey = key && uid ? scopedKey(`tropos.height.${key}`, uid) : null;
  const observer = useRef<ResizeObserver | null>(null);
  const measure = useCallback(
    (element: HTMLElement | null) => {
      observer.current?.disconnect();
      observer.current = null;
      if (!element || !name || !key) return;
      const record = () => {
        // `offsetHeight` is the laid-out height, whatever transform an
        // entrance is still playing on the block.
        const height = element.offsetHeight;
        if (height <= 0 || heights.get(name) === height) return;
        heights.set(name, height);
        if (uidKey) {
          const kept: Kept = { height, ...screenNow() };
          writeString(uidKey, JSON.stringify(kept));
        }
      };
      record();
      if (typeof ResizeObserver === "undefined") return;
      observer.current = new ResizeObserver(record);
      observer.current.observe(element);
    },
    [key, name, uidKey]
  );

  let height: number | null = null;
  if (name && key) {
    height = heights.get(name) ?? null;
    if (height === null && uidKey && !asked.has(name)) {
      asked.add(name);
      const kept = readJson<unknown>(uidKey, null);
      const screen = screenNow();
      if (
        isKept(kept) &&
        kept.width === screen.width &&
        kept.text === screen.text
      ) {
        height = kept.height;
        heights.set(name, height);
      }
    }
  }
  return { measure, height };
}

/** Forgets every height held in memory: for tests, which share the module. */
export function __resetRememberedHeightsForTests(): void {
  heights.clear();
  asked.clear();
}
