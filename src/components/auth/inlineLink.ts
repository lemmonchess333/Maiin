/** A link inside a sentence. It stands on the sentence's own line, as an
 *  inline-flex box does not (its words sat 2px low), and its 44px target is
 *  a layer behind the words, so the line keeps its own height. */
export const INLINE_LINK =
  "relative font-semibold link-inline hover:text-muted-foreground after:absolute after:-inset-x-2 after:-inset-y-3.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-sm";
