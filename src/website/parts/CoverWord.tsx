import type { CSSProperties } from "react";
import { clsx } from "clsx";
import { COVER_WORDS, type CoverWordName } from "@/website/art/coverWords";

export type CoverTone = "lift" | "run" | "food" | "rest" | "ink" | "white";

/**
 * A day's, a sport's or Pro's name across the whole column. The words a
 * person hears or searches for are real text; what they see is the drawn
 * outline (`art/coverWords.ts`), which fills the same measure for every
 * word at every width, and is there before any font is.
 *
 * It names one thing. A sentence is Barlow (`docs/website/design.md`).
 */
export default function CoverWord({
  word,
  tone,
  as: As = "h2",
  id,
  className,
}: {
  word: CoverWordName;
  tone: CoverTone;
  as?: "h2" | "p" | "span";
  id?: string;
  className?: string;
}) {
  const art = COVER_WORDS[word];
  return (
    <As id={id} className={clsx("relative leading-none", className)}>
      <span className="sr-only">{word}</span>
      <span
        aria-hidden="true"
        className="site-word"
        data-tone={tone}
        style={
          {
            "--word": `url("${art.src}")`,
            "--share": `${String(art.share * 100)}%`,
            aspectRatio: `${String(art.width)} / ${String(art.height)}`,
          } as CSSProperties
        }
      />
    </As>
  );
}
