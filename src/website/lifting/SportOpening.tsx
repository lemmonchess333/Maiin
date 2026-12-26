import "./SportOpening.css";
import type { ReactNode } from "react";
import SiteHeadline from "@/website/blocks/SiteHeadline";
import type { CoverWordName } from "@/website/art/coverWords";
import AppScreen from "@/website/parts/AppScreen";
import CoverWord, { type CoverTone } from "@/website/parts/CoverWord";
import { SCREENS } from "@/website/screens";
import type { ScreenName } from "@/website/screens/names";

/** * How Lifting, Food and Social open, and Running over its photograph
 * (`RunHero`): the name across the column, then the page's promise with the
 * app's own screen under it, beside the picture. A visitor has read what it
 * is before the photograph has arrived. On a phone the picture follows the
 * words, edge to edge, and the screen stands over its foot.
 */
export default function SportOpening({
  word,
  tone,
  title,
  lede,
  picture,
  screen,
  note,
}: {
  word: CoverWordName;
  tone: CoverTone;
  title: string;
  lede: ReactNode;
  picture: ReactNode;
  /** The app's screen for this, how far down it to start, and what the part
   *  shown holds. */
  screen: { name: ScreenName; from: number; shape?: string; alt: string };
  /** Under the screen: whose it is. */
  note: string;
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
        </p>{" "}
      </div>
      <div className="sport-opening-picture">{picture}</div>
      <div className="sport-opening-app">
        <AppScreen
          {...SCREENS[screen.name]}
          alt={screen.alt}
          from={screen.from}
          shape={screen.shape ?? "1"}
        />
        <p className="site-small">{note}</p>
      </div>
    </section>
  );
}
