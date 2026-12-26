/**
 * The font files the first screen draws with, preloaded from
 * `dist/index.html` (vite.config.ts's `firstPaintFontsPlugin`).
 *
 * The faces are self-hosted through @font-face CSS, so the browser
 * learns a font file exists only once the stylesheet has arrived and a
 * text node needs the face: on a first visit on the web the text draws in
 * the fallback face and then swaps. A `<link rel=preload as=font>` in the
 * HTML starts the downloads with the stylesheet instead.
 *
 * Only the Latin subset of each, the one an English screen uses: the other
 * subsets (Vietnamese, Latin Extended) stay on demand through their
 * `unicode-range`. Barlow is the single UI face on first paint, one static
 * file for each of the four weights the calmer ladder sets (400–700,
 * src/styles/barlow.css). The fifth is the face of Home's title
 * (src/styles/archivo-cover.css, 11 KB): found only once the title was
 * drawn, it changed the letters a moment later, at every launch. Archivo
 * Variable loads lazily, with the medal and share-card chunks.
 */
import type { HtmlTagDescriptor } from "vite";

export const FIRST_PAINT_FONTS = [
  /^assets\/barlow-latin-400-normal-[\w-]+\.woff2$/,
  /^assets\/barlow-latin-500-normal-[\w-]+\.woff2$/,
  /^assets\/barlow-latin-600-normal-[\w-]+\.woff2$/,
  /^assets\/barlow-latin-700-normal-[\w-]+\.woff2$/,
  /^assets\/archivo-cover-latin-900-italic-[\w-]+\.woff2$/,
] as const;

/** The website's: its headline is Barlow Bold and its text Regular. The
 *  other weights wait for the stylesheet, so they never hold up either. */
export const WEBSITE_FIRST_PAINT_FONTS: readonly RegExp[] = [
  FIRST_PAINT_FONTS[0],
  FIRST_PAINT_FONTS[3],
];

/**
 * One preload tag per first-paint font, from the emitted file names.
 * Throws when any is missing, so a renamed font file fails the
 * build instead of quietly dropping its preload.
 *
 * `crossorigin` is required: fonts are fetched in CORS mode even from
 * the same origin, and a preload without it is fetched twice.
 */
export function firstPaintFontPreloads(
  emittedFiles: readonly string[],
  base: string,
  fonts: readonly RegExp[] = FIRST_PAINT_FONTS
): HtmlTagDescriptor[] {
  return fonts.map((pattern) => {
    const file = emittedFiles.find((name) => pattern.test(name));
    if (!file)
      throw new Error(
        `first-paint font missing from the build: nothing matches ${pattern}`
      );
    return {
      tag: "link",
      attrs: {
        rel: "preload",
        as: "font",
        type: "font/woff2",
        href: `${base}${file}`,
        crossorigin: "",
      },
      injectTo: "head",
    };
  });
}
