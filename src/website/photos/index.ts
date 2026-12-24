/**
 * The website's photographs, by name. The files and `sizes.json` are
 * written by `scripts/website/sitePhotos.ts` from `manifest.json`, which
 * also holds each one's words and where it came from: a new picture is a
 * row there and one run of the script. `sitePhotos.test.ts` holds the three
 * together.
 */
import sizes from "./sizes.json";

export type SitePhotoName = keyof typeof sizes;

const FILES = import.meta.glob<string>("./*.webp", {
  eager: true,
  query: "?no-inline",
  import: "default",
});

export interface SitePhoto {
  /** Width over height. */
  ratio: number;
  src: string;
  srcSet: string;
  /** The widest file, for the `width` and `height` that hold its place. */
  width: number;
}

export function sitePhoto(name: SitePhotoName): SitePhoto {
  const { ratio, widths } = sizes[name];
  const file = (width: number) => FILES[`./${name}-${String(width)}.webp`];
  const middle = widths.find((w) => w >= 800) ?? widths[widths.length - 1];
  return {
    ratio,
    src: file(middle),
    srcSet: widths.map((w) => `${file(w)} ${String(w)}w`).join(", "),
    width: widths[widths.length - 1],
  };
}
