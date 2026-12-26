import { Fragment, useState } from "react";
import { cn } from "@/lib/utils";

interface RollingNumberProps {
  /** Numeric value used to determine roll direction (increasing rolls up, decreasing rolls down). */
  value: number;
  /** Pre-formatted string to render; defaults to `value.toLocaleString()`. */
  formatted?: string;
  className?: string;
}

/**
 * Lightweight vertical-slot digit roller for live counters (water totals,
 * social props counts).
 *
 * - Renders plain text on initial mount (zero extra DOM nodes, no entrance roll).
 * - When `value` changes, right-aligns the previous and next formatted strings
 *   and rolls ONLY the digits that actually changed (`ds-digit-up` /
 *   `ds-digit-down`, transform only, 260 ms `--ease-out`, gated on
 *   `prefers-reduced-motion: no-preference`), each pushed in by the one
 *   before it leaving.
 * - Mounts a single node per character slot so `textContent` and screen readers
 *   always read the exact figure once.
 */
export function RollingNumber({
  value,
  formatted,
  className,
}: RollingNumberProps) {
  const text = formatted ?? value.toLocaleString();
  const [tracker, setTracker] = useState<{
    value: number;
    text: string;
    prevText: string;
    dir: "up" | "down" | null;
    step: number;
  }>({
    value,
    text,
    prevText: text,
    dir: null,
    step: 0,
  });

  if (value !== tracker.value || text !== tracker.text) {
    const dir =
      value > tracker.value
        ? "up"
        : value < tracker.value
          ? "down"
          : tracker.dir;
    setTracker({
      value,
      text,
      prevText: tracker.text,
      dir,
      step: tracker.step + 1,
    });
  }

  // Initial render (and unchanged text): plain text, no animation or wrapper spans.
  if (tracker.step === 0 || !tracker.dir) {
    return className ? <span className={className}>{text}</span> : <>{text}</>;
  }

  const chars = Array.from(text);
  const prevChars = Array.from(tracker.prevText);
  const animClass = tracker.dir === "up" ? "ds-digit-up" : "ds-digit-down";

  const content = chars.map((ch, i) => {
    // Compare right-aligned slots so "9" → "10" rolls both slots while
    // "1,250" → "1,500" leaves "1," steady and rolls only "500".
    const fromRight = chars.length - 1 - i;
    const prevIdx = prevChars.length - 1 - fromRight;
    const prevCh = prevIdx >= 0 ? prevChars[prevIdx] : undefined;
    const changedDigit = /\d/.test(ch) && ch !== prevCh;
    if (!changedDigit) {
      return <Fragment key={`s-${fromRight}`}>{ch}</Fragment>;
    }
    return (
      <span
        key={`d-${fromRight}-${tracker.step}`}
        className="ds-digit-slot inline-block"
      >
        <span
          data-from={prevCh !== undefined && /\d/.test(prevCh) ? prevCh : ""}
          className={cn("relative inline-block", animClass)}
        >
          {ch}
        </span>
      </span>
    );
  });

  return className ? (
    <span className={className}>{content}</span>
  ) : (
    <>{content}</>
  );
}

export default RollingNumber;
