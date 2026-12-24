import type { ReactNode } from "react";
import SiteHeadline from "@/website/blocks/SiteHeadline";
import CoverWord, { type CoverTone } from "@/website/parts/CoverWord";
import type { CoverWordName } from "@/website/art/coverWords";

/**
 * How a page opens: its picture, its name across the column where it has
 * one, then what it says in a headline and a lede. A page without either
 * opens on its headline alone. `children` stand under the lede.
 *
 * With a name the headline steps down to the section's size, so the name
 * is the one largest thing on the screen.
 */
export default function PageOpening({
  title,
  lede,
  word,
  tone = "ink",
  picture,
  children,
}: {
  title: string;
  lede?: ReactNode;
  /** The page's name in the cover face: "Lifting". */
  word?: CoverWordName;
  tone?: CoverTone;
  /** Drawn in the wide column, above the name. */
  picture?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className="pb-14 md:pb-20 xl:pb-24">
      {picture && (
        <div className="site-wide pt-2">
          <div className="site-picture">{picture}</div>
        </div>
      )}
      <div
        className={`site-container ${picture ? "pt-6 md:pt-10" : "pt-10 md:pt-16"}`}
      >
        {word && (
          <CoverWord word={word} tone={tone} as="p" className="mb-7 md:mb-12" />
        )}
        {word ? (
          <div className="grid gap-x-12 gap-y-5 lg:grid-cols-2">
            <SiteHeadline className="site-h1--named">{title}</SiteHeadline>
            <div>
              {lede && (
                <p className="site-lede max-w-[34em] text-muted-foreground lg:pt-2">
                  {lede}
                </p>
              )}
              {children && <div className="mt-6">{children}</div>}
            </div>
          </div>
        ) : (
          <>
            <SiteHeadline className="max-w-[13em]">{title}</SiteHeadline>
            {lede && (
              <p className="site-lede mt-5 max-w-[36em] text-muted-foreground md:mt-7">
                {lede}
              </p>
            )}
            {children && <div className="mt-6">{children}</div>}
          </>
        )}
      </div>
    </section>
  );
}
