import "./SportOpening.css";
import type { ReactNode } from "react";
import SiteHeadline from "@/website/blocks/SiteHeadline";
import type { CoverWordName } from "@/website/art/coverWords";
import AppScreen from "@/website/parts/AppScreen";
import CoverWord, { type CoverTone } from "@/website/parts/CoverWord";
import { SCREENS } from "@/website/screens";
import type { ScreenName } from "@/website/screens/names";

/** Lifting, Food and Social open with a sport name, a headline, and a
 * real app capture. The photograph comes first on a narrow screen. */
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
