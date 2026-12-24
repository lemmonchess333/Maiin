import "./SportOpening.css";
import type { ReactNode } from "react";
import SiteHeadline from "@/website/blocks/SiteHeadline";
import type { CoverWordName } from "@/website/art/coverWords";
import CoverWord, { type CoverTone } from "@/website/parts/CoverWord";

/**
 * How Lifting and Food open: the sport's name across the column, then the
 * page's promise beside its picture, so a visitor has read what it is
 * before the photograph has arrived. On a phone the picture follows the
 * words, edge to edge.
 */
export default function SportOpening({
  word,
  tone,
  title,
  lede,
  picture,
  children,
}: {
  word: CoverWordName;
  tone: CoverTone;
  title: string;
  lede: ReactNode;
  picture: ReactNode;
  /** Under the lede. */
  children?: ReactNode;
}) {
  return (
    <section className="sport-opening site-container" data-word={word}>
      <CoverWord
        word={word}
        tone={tone}
        as="p"
        className="sport-opening-word"
      />
      <div className="sport-opening-words">
        <SiteHeadline className="site-h1--named">{title}</SiteHeadline>
        <p className="site-lede mt-4 max-w-[32em] text-muted-foreground md:mt-5">
          {lede}
        </p>
        {children}
      </div>
      <div className="sport-opening-picture">{picture}</div>
    </section>
  );
}
