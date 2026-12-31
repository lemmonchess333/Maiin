/** A link inside a sentence. It stands on the sentence's own line, as an
 *  inline-flex box does not (its words sat 2px low), and its 44px target is
 *  a layer behind the words, so the line keeps its own height. The 8px at
 *  each side are padding taken back by the margin, so the layer stays inside
 *  the link's own box, and px, so larger text does not grow it past the
 *  line's end. */
export const INLINE_LINK =
  "relative -mx-[8px] px-[8px] font-semibold link-inline hover:text-muted-foreground after:absolute after:inset-x-0 after:-inset-y-[14px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-sm";

/** The marks and links of the two lilac-lit pages, checking the inbox and
 *  the health agreement (owner, 26 December 2026, DESIGN_DECISIONS §14ba).
 *  Everywhere else a link is the page's ink. In a sentence it keeps its
 *  underline, so it is never told by its colour alone. */
export const LIT_PAGE_INK = "text-lifting-strong";
